import { connectDB } from '@/lib/db';
import { User } from '@/models/User';
import { NextRequest, NextResponse } from 'next/server';
import { randomInt } from 'node:crypto';
import { sendVerificationEmail } from '@/lib/mail';
import { registerSchema } from '@/lib/validations';
import { logApiError, logApiAction } from '@/lib/telegramLogger';
import { getClientIp } from '@/lib/clientIp';
import { consumeAttempt } from '@/lib/rateLimit';
import { hashPassword } from '@/lib/password';
import { invalidateApiCache } from '@/lib/api-cache';
export async function POST(request: NextRequest) {
    try {
        await connectDB();
        let body;
        try {
          body = await request.json();
        } catch {
          // Body không phải JSON hợp lệ là lỗi của client (400), không phải lỗi hệ thống (500)
          return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
        }
        const parseResult = registerSchema.safeParse(body);
        if (!parseResult.success) {
            return NextResponse.json({ error: JSON.parse(parseResult.error.message)[0].message }, { status: 400 });
        }
        const { email, password, name, avatar } = parseResult.data;
        const normalizedEmail = email.toLowerCase().trim();

        // Chống spam đăng ký & chống dò email đặc quyền: đếm lượt nguyên tử theo IP trước khi kiểm tra email
        const ip = getClientIp(request.headers);
        const registerAttempt = await consumeAttempt(`register:${ip}`);
        if (!registerAttempt.allowed) {
            return NextResponse.json(
                { error: `Bạn đã thực hiện đăng ký quá nhiều lần. Vui lòng thử lại sau ${registerAttempt.retryAfterMinutes} phút.` },
                { status: 429 }
            );
        }

        const rootAdminEmail = (process.env.ADMIN_USERNAME || '').toLowerCase().trim();
        const testUserEmail = (process.env.TEST_USERNAME || '').toLowerCase().trim();

        if (rootAdminEmail && normalizedEmail === rootAdminEmail) {
            return NextResponse.json(
                { error: 'Địa chỉ email này dành riêng cho Quản trị viên và không được phép đăng ký trực tiếp' },
                { status: 400 }
            );
        }

        if (testUserEmail && normalizedEmail === testUserEmail) {
            return NextResponse.json(
                { error: 'Địa chỉ email này dành riêng cho Tài khoản kiểm thử và không được phép đăng ký trực tiếp' },
                { status: 400 }
            );
        }

        if (!normalizedEmail.endsWith('@gmail.com')) {
            return NextResponse.json({ error: 'Vui lòng sử dụng tài khoản Gmail hợp lệ' }, { status: 400 });
        }

        // Chống spam hộp thư mục tiêu qua nhiều IP: tối đa 3 lượt / 15 phút cho mỗi email
        const emailAttempt = await consumeAttempt(`register-email:${normalizedEmail}`, {
            max: 3,
            lockMs: 15 * 60 * 1000,
        });
        if (!emailAttempt.allowed) {
            return NextResponse.json(
                { error: `Email này đã yêu cầu mã xác thực quá nhiều lần. Vui lòng thử lại sau ${emailAttempt.retryAfterMinutes} phút.` },
                { status: 429 }
            );
        }

        let user = await User.findOne({ email: normalizedEmail }).select('+password +verificationCode');
        if (user) {
            if (user.isVerified || user.role === 'admin') {
                return NextResponse.json({ error: 'Email đã được sử dụng' }, { status: 400 });
            }
        }
        const hashedPassword = await hashPassword(password, 12);
        const verificationCode = randomInt(100000, 1000000).toString();
        const now = Date.now();
        const otpExpiresAt = new Date(now + 15 * 60 * 1000);
        const verificationExpiresAt = new Date(now + 24 * 60 * 60 * 1000);
        const isNewUser = !user;
        const previousState = user
            ? {
                  password: user.password,
                  name: user.name,
                  avatar: user.avatar,
                  isVerified: user.isVerified,
                  verificationCode: user.verificationCode,
                  otpExpiresAt: user.otpExpiresAt,
                  verificationExpiresAt: user.verificationExpiresAt,
                  verificationAttempts: user.verificationAttempts,
              }
            : null;

        if (user) {
            user.password = hashedPassword;
            user.name = name;
            user.isVerified = false;
            user.verificationCode = verificationCode;
            user.otpExpiresAt = otpExpiresAt;
            if (!user.verificationExpiresAt || user.verificationExpiresAt.getTime() <= now) {
                user.verificationExpiresAt = verificationExpiresAt;
            }
            user.verificationAttempts = 0;
            if (avatar) user.avatar = avatar;
            await user.save();
        } else {
            try {
                user = await User.create({
                    email: normalizedEmail,
                    password: hashedPassword,
                    name,
                    avatar: avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(name)}`,
                    role: 'guest',
                    isVerified: false,
                    verificationCode,
                    otpExpiresAt,
                    verificationExpiresAt,
                    verificationAttempts: 0,
                });
            } catch (createErr) {
                const mongoCode = (createErr as { code?: number } | null)?.code;
                if (mongoCode === 11000) {
                    return NextResponse.json(
                        { error: 'Email đã được sử dụng hoặc đang chờ xác thực' },
                        { status: 409 }
                    );
                }
                throw createErr;
            }
        }

        try {
            await sendVerificationEmail(normalizedEmail, verificationCode);
        } catch (mailError) {
            // Hoàn tác trạng thái DB nếu gửi mail thất bại để tránh để lại tài khoản/OTP lỗi dở dang
            if (isNewUser) {
                await User.deleteOne({ _id: user._id, isVerified: false }).catch(() => {});
            } else if (previousState) {
                user.password = previousState.password;
                user.name = previousState.name;
                user.avatar = previousState.avatar;
                user.isVerified = previousState.isVerified;
                user.verificationCode = previousState.verificationCode;
                user.otpExpiresAt = previousState.otpExpiresAt;
                user.verificationExpiresAt = previousState.verificationExpiresAt;
                user.verificationAttempts = previousState.verificationAttempts;
                await user.save().catch(() => {});
            }
            console.error('Lỗi gửi email:', mailError);
            void logApiError({
                module: '[POST] /api/auth/register (Send Mail)',
                error: mailError,
                request,
                metadata: { email: normalizedEmail },
                statusCode: 500,
            });
            return NextResponse.json({ error: 'Không thể gửi email xác thực. Vui lòng thử lại.' }, { status: 500 });
        }

        await invalidateApiCache('admin:users');

        // Ghi nhận log đăng ký tài khoản mới lên Telegram
        void logApiAction({
            module: 'Xác thực (Auth)',
            action: 'Đăng ký tài khoản mới',
            request,
            details: {
                'Email': normalizedEmail,
                'Tên': name,
                'Trạng thái': 'Đã gửi mã xác thực qua email',
            },
            level: 'info',
        });

        return NextResponse.json({
            message: 'Vui lòng kiểm tra email để nhận mã xác thực',
            requireVerification: true,
            email: user.email
        });
    } catch (error) {
        console.error('Lỗi đăng ký:', error);
        void logApiError({
            module: '[POST] /api/auth/register',
            error,
            request,
            statusCode: 500,
        });
        return NextResponse.json({ error: 'Đăng ký không thành công' }, { status: 500 });
    }
}

'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  ShieldAlert,
} from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

const INTRO_URL = 'https://project-su.vercel.app/';

function getPasswordStrength(value: string): number {
  let score = 0;
  if (value.length >= 6) score += 1;
  if (value.length >= 10) score += 1;
  if (/[A-Z]/.test(value) && /[a-z]/.test(value)) score += 1;
  if (/\d/.test(value) || /[^A-Za-z0-9]/.test(value)) score += 1;
  return score;
}

const STRENGTH_LABELS = ['Rất yếu', 'Yếu', 'Trung bình', 'Khá', 'Mạnh'] as const;
const STRENGTH_COLORS = [
  'bg-transparent',
  'bg-red-500',
  'bg-orange-500',
  'bg-yellow-500',
  'bg-emerald-500',
] as const;

export default function ResetPasswordClient({
  token,
  isValid,
}: {
  token: string;
  isValid: boolean;
}) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState<{
    target: 'password' | 'confirmPassword' | 'form';
    message: string;
    showContact?: boolean;
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  const strength = getPasswordStrength(password);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (!password || password.length < 6 || password.length > 72) {
      setError({
        target: 'password',
        message: !password
          ? 'Nhập mật khẩu mới.'
          : password.length < 6
            ? 'Mật khẩu cần ít nhất 6 ký tự.'
            : 'Mật khẩu không được dài quá 72 ký tự.',
      });
      event.currentTarget.querySelector<HTMLInputElement>('#reset-new-password')?.focus();
      return;
    }
    if (password !== confirmPassword) {
      setError({
        target: 'confirmPassword',
        message: confirmPassword
          ? 'Hai mật khẩu chưa khớp. Hãy nhập lại mật khẩu mới.'
          : 'Nhập lại mật khẩu mới để xác nhận.',
      });
      event.currentTarget.querySelector<HTMLInputElement>('#reset-confirm-password')?.focus();
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError({
          target: 'form',
          message: data.error || 'Chưa lưu được mật khẩu mới. Hãy thử lại.',
          showContact: res.status === 400,
        });
        return;
      }
      setIsSuccess(true);
      setPassword('');
      setConfirmPassword('');
    } catch {
      setError({
        target: 'form',
        message: 'Chưa kết nối được với máy chủ. Hãy kiểm tra kết nối mạng và thử lại.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main
      id="main-content"
      className="min-h-dvh flex items-center justify-center px-4 pt-20 pb-12 relative overflow-hidden"
    >
      <div
        className="enter-up enter-up-12 w-full max-w-md rounded-2xl border border-border/80 bg-card/85 backdrop-blur-md p-6 sm:p-8 shadow-xl"
        style={{ animationDuration: '280ms' }}
      >
        {!isValid ? (
          <div className="space-y-5 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-destructive/25 bg-destructive/10 text-destructive">
              <ShieldAlert className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="space-y-2">
              <h1 className="text-xl sm:text-2xl font-bold text-foreground text-balance">
                Không thể dùng liên kết này
              </h1>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Liên kết đặt lại mật khẩu chỉ dùng được một lần và hết hạn sau 30 phút.
                Hãy mở email mới nhất hoặc liên hệ quản trị viên để nhận liên kết mới.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-1">
              <Link
                href="/contact"
                className={cn(buttonVariants({ variant: 'default' }), 'rounded-[10px]')}
              >
                Liên hệ quản trị viên
              </Link>
              <Link
                href="/"
                className={cn(buttonVariants({ variant: 'outline' }), 'rounded-[10px]')}
              >
                Về trang chủ
              </Link>
            </div>
          </div>
        ) : isSuccess ? (
          <div className="space-y-5 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="space-y-2">
              <h1 className="text-xl sm:text-2xl font-bold text-foreground">
                Đã đặt lại mật khẩu
              </h1>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Các phiên đăng nhập cũ đã kết thúc. Hãy đăng nhập lại bằng mật khẩu mới.
              </p>
            </div>
            <div className="flex flex-col gap-2.5 pt-1">
              <Link
                href="/"
                className={cn(buttonVariants({ variant: 'default' }), 'w-full rounded-[10px]')}
              >
                Về trang chủ để đăng nhập
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="text-center space-y-2">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-border bg-secondary text-primary">
                <KeyRound className="h-5 w-5" aria-hidden="true" />
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-foreground">
                Đặt lại mật khẩu
              </h1>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Sau khi lưu, bạn cần đăng nhập lại trên các thiết bị của mình.
              </p>
            </div>

            <form onSubmit={handleSubmit} noValidate autoComplete="off" className="space-y-5">
              <div className="space-y-1.5">
                <label
                  htmlFor="reset-new-password"
                  className="block text-xs font-medium text-foreground"
                >
                  Mật khẩu mới
                </label>
                <div className="relative">
                  <Lock
                    className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none"
                    aria-hidden="true"
                  />
                  <Input
                    id="reset-new-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Nhập mật khẩu mới"
                    aria-invalid={error?.target === 'password'}
                    aria-describedby={error?.target === 'password' ? 'reset-password-error' : 'reset-password-hint'}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (error) setError(null);
                    }}
                    disabled={isSubmitting}
                    className="h-11 pl-10 pr-10 bg-background/80"
                    required
                  />
                  {password.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Ẩn mật khẩu mới' : 'Hiện mật khẩu mới'}
                      aria-pressed={showPassword}
                      className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-[8px] text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  )}
                </div>

                {error?.target === 'password' ? (
                  <p id="reset-password-error" role="alert" className="text-xs text-destructive">
                    {error.message}
                  </p>
                ) : (
                  <p id="reset-password-hint" className="text-xs text-muted-foreground">
                    Dùng từ 6 đến 72 ký tự.
                  </p>
                )}

                {password.length >= 6 && password.length <= 72 && (
                  <div className="flex items-center gap-3 pt-1">
                    <div aria-hidden="true" className="flex flex-1 gap-1.5 h-1.5">
                      {[1, 2, 3, 4].map((level) => (
                        <div
                          key={level}
                          className="flex-1 overflow-hidden rounded-full bg-muted"
                        >
                          <div
                            className={cn(
                              'h-full transition-all duration-200',
                              strength >= level ? STRENGTH_COLORS[strength] : 'w-0'
                            )}
                          />
                        </div>
                      ))}
                    </div>
                    <p className="text-xs font-medium text-muted-foreground">
                      Mật khẩu {STRENGTH_LABELS[strength].toLowerCase()}
                    </p>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="reset-confirm-password"
                  className="block text-xs font-medium text-foreground"
                >
                  Xác nhận mật khẩu mới
                </label>
                <div className="relative">
                  <Lock
                    className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none"
                    aria-hidden="true"
                  />
                  <Input
                    id="reset-confirm-password"
                    name="confirmPassword"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Nhập lại mật khẩu mới"
                    aria-invalid={error?.target === 'confirmPassword'}
                    aria-describedby={error?.target === 'confirmPassword' ? 'reset-confirm-error' : undefined}
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (error && error.target !== 'password') setError(null);
                    }}
                    disabled={isSubmitting}
                    className="h-11 pl-10 pr-10 bg-background/80"
                    required
                  />
                  {confirmPassword.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                      aria-label={
                        showConfirmPassword ? 'Ẩn mật khẩu đã nhập lại' : 'Hiện mật khẩu đã nhập lại'
                      }
                      aria-pressed={showConfirmPassword}
                      className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-[8px] text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
                    >
                      {showConfirmPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  )}
                </div>
                {error?.target === 'confirmPassword' && (
                  <p id="reset-confirm-error" role="alert" className="text-xs text-destructive">
                    {error.message}
                  </p>
                )}
              </div>

              {error?.target === 'form' && (
                <div role="alert" className="space-y-2 rounded-[10px] border border-destructive/25 bg-destructive/10 px-3 py-2 text-sm">
                  <p className="text-destructive">{error.message}</p>
                  {error.showContact && (
                    <Link href="/contact" className="inline-block font-medium underline underline-offset-4">
                      Liên hệ quản trị viên
                    </Link>
                  )}
                </div>
              )}

              <Button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-11 rounded-[10px] font-medium"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
                    Đang lưu mật khẩu…
                  </>
                ) : (
                  'Lưu mật khẩu mới'
                )}
              </Button>
            </form>
          </div>
        )}
        {isValid && (
          <div className="mt-5 border-t border-border/60 pt-4 text-center">
            <a
              href={INTRO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-6 items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              Trang chủ Sutie Reader
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="sr-only">(mở trong thẻ mới)</span>
            </a>
          </div>
        )}
      </div>
    </main>
  );
}

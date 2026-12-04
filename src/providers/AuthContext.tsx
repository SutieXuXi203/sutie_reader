'use client';
import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, ReactNode } from 'react';
import { notify } from '@/lib/notify';
import { getCurrentUserAction, logoutAction } from '@/actions/authActions';
import { clearImageCache, syncImageCacheOwner } from '@/lib/imageCacheClient';
export interface User {
    id: string;
    email: string;
    name: string;
    avatar?: string;
    role: 'guest' | 'user' | 'admin';
}
interface AuthContextType {
    user: User | null;
    isLoading: boolean;
    login: (userData: User) => void;
    logout: () => Promise<void>;
    checkAuth: () => Promise<void>;
    isAdmin: boolean;
}
const AuthContext = createContext<AuthContextType | undefined>(undefined);
export function AuthProvider({
    children,
    initialUser,
}: {
    children: ReactNode;
    initialUser?: User | null;
}) {
    const hasInitialAuth = initialUser !== undefined;
    const [user, setUser] = useState<User | null>(initialUser ?? null);
    const [isLoading, setIsLoading] = useState(!hasInitialAuth);
    const checkAuth = useCallback(async () => {
        try {
            const authUser = await getCurrentUserAction();
            setUser(authUser as User | null);
        } catch (error) {
            console.error('Failed to check auth', error);
            setUser(null);
        } finally {
            setIsLoading(false);
        }
    }, []);
    useEffect(() => {
        if (!hasInitialAuth) {
            let active = true;
            void getCurrentUserAction()
                .then((authUser) => {
                    if (active) {
                        setUser(authUser as User | null);
                    }
                })
                .catch((error) => {
                    console.error('Failed to check auth', error);
                    if (active) {
                        setUser(null);
                    }
                })
                .finally(() => {
                    if (active) {
                        setIsLoading(false);
                    }
                });
            return () => {
                active = false;
            };
        }
    }, [hasInitialAuth]);

    // Cache ảnh của Service Worker gắn với một tài khoản: đổi tài khoản / hết phiên thì xóa
    useEffect(() => {
        if (isLoading) return;
        syncImageCacheOwner(user?.id ?? null);
    }, [user?.id, isLoading]);

    // Tự động kiểm tra và đồng bộ lại vai trò khi người dùng quay lại tab trình duyệt (tối đa 1 lần / 60 giây)
    useEffect(() => {
        let lastChecked = Date.now();
        const handleRecheck = () => {
            if (typeof document !== 'undefined' && document.visibilityState === 'visible' && Date.now() - lastChecked > 60_000) {
                lastChecked = Date.now();
                void checkAuth();
            }
        };

        window.addEventListener('focus', handleRecheck);
        document.addEventListener('visibilitychange', handleRecheck);
        return () => {
            window.removeEventListener('focus', handleRecheck);
            document.removeEventListener('visibilitychange', handleRecheck);
        };
    }, [checkAuth]);
    const login = useCallback((userData: User) => {
        setUser(userData);
        setIsLoading(false);
    }, []);
    const logout = useCallback(async () => {
        try {
            const res = await logoutAction();
            if (res.success) {
                void clearImageCache();
                setUser(null);
                setIsLoading(false);
                notify.success('Đăng xuất thành công');
            } else {
                notify.error('Đăng xuất không thành công');
            }
        } catch (error) {
            console.error('Logout failed', error);
            notify.error('Đã xảy ra lỗi khi đăng xuất');
        }
    }, []);
    const value = useMemo(
        () => ({
            user,
            isLoading,
            login,
            logout,
            checkAuth,
            isAdmin: user?.role === 'admin',
        }),
        [user, isLoading, login, logout, checkAuth]
    );

    return (
        <AuthContext.Provider value={value}>
            {children}
        </AuthContext.Provider>
    );
}
export function useAuth() {
    const context = useContext(AuthContext);
    if (context === undefined) {
        throw new Error('useAuth must be used within an AuthProvider');
    }
    return context;
}

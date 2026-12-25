'use client';

import { useState, useCallback } from 'react';
import Link from 'next/link';
import { motion } from 'motion/react';
import { ArrowLeft, Mail } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useAuth } from '@/providers/AuthContext';
import { notify } from '@/lib/notify';
import { TypewriterPlaceholder } from '@/components/TypewriterPlaceholder';

const APPLE_SPRING = { type: 'spring' as const, stiffness: 420, damping: 32 };

export default function ContactPage() {
  const { user } = useAuth();
  const [isSending, setIsSending] = useState(false);
  const [message, setMessage] = useState('');
  const [isMessageFocused, setIsMessageFocused] = useState(false);

  const handleContactSubmit = useCallback(async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsSending(true);
    const formData = new FormData(e.currentTarget);
    const name = formData.get('name') as string || user?.name || '';
    const email = formData.get('email') as string || user?.email || '';
    const msg = formData.get('message') as string || message;
    try {
      const response = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, message: msg }),
      });
      if (response.ok) {
        (e.target as HTMLFormElement).reset();
        setMessage('');
        notify.success('Đã gửi tin nhắn', 'Cảm ơn bạn đã liên hệ với Sutie Reader.');
      } else {
        const errorData = await response.json();
        notify.error(errorData.error || 'Chưa gửi được tin nhắn. Hãy thử lại sau.');
      }
    } catch (error) {
      console.error('Lỗi khi gửi liên hệ:', error);
      notify.error('Chưa gửi được tin nhắn. Hãy thử lại sau.');
    } finally {
      setIsSending(false);
    }
  }, [user, message]);

  return (
    <div className="min-h-screen text-foreground transition-colors pt-24 pb-0 flex flex-col justify-between relative">
      <div className="fixed inset-0 pointer-events-none bg-[radial-gradient(var(--primary)_1px,transparent_1px)] opacity-[0.05] z-0" aria-hidden="true" />
      
      {/* Decorative Orbs (radial-gradient không dùng blur-[120px]) */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden z-0" aria-hidden="true">
        <div className="absolute top-[8%] left-[2%] w-48 h-48 rounded-full border border-primary/10 bg-primary/5 opacity-30 animate-float-y-soft float-y-fast" />
        <div className="absolute top-[12%] right-[4%] w-[460px] h-[460px] rounded-full bg-[radial-gradient(circle,color-mix(in_oklab,var(--primary)_16%,transparent)_0%,transparent_70%)] opacity-45 animate-float-y-soft float-y-slow" />
      </div>

      <main id="main-content" className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full flex-1 flex flex-col items-center">
        <div className="max-w-2xl w-full mt-4">
          <div
            className="enter-up mb-8"
            style={{ animationDuration: '220ms' }}
          >
            <motion.div whileTap={{ scale: 0.97 }} transition={APPLE_SPRING} className="inline-block">
              <Link
                href="/"
                className={cn(
                  buttonVariants({ variant: 'ghost', size: 'sm' }),
                  'mb-4 -ml-4 text-primary rounded-[8px] hover:bg-secondary transition-colors font-bold'
                )}
              >
                <ArrowLeft className="w-4 h-4 mr-2" />
                Về trang chủ
              </Link>
            </motion.div>
          </div>

          {/* Contact Form Section Stretched */}
          <section
            className="enter-up enter-up-12 border border-border bg-card/50 backdrop-blur-md rounded-[8px] p-6 md:p-8 shadow-sm"
            style={{ animationDuration: '260ms', animationDelay: '40ms' }}
          >
            <div
              className="enter-up enter-up-8 text-center mb-6"
              style={{ animationDuration: '220ms', animationDelay: '80ms' }}
            >
              <p className="text-[10px] font-bold uppercase tracking-wider text-primary mb-1.5 flex items-center justify-center gap-1.5">
                <Mail className="w-3.5 h-3.5" />
                Liên hệ
              </p>
              <h1 className="text-lg sm:text-xl font-extrabold text-foreground mb-2">Gửi tin nhắn cho Sutie Reader</h1>
              <p className="text-xs text-muted-foreground max-w-sm mx-auto leading-relaxed">
                Bạn muốn góp ý, báo lỗi hay cần hỗ trợ? Nếu gặp lỗi khi đọc, hãy ghi rõ tên truyện, chương và số trang.
              </p>
            </div>
            
            <form onSubmit={handleContactSubmit} className="space-y-4">
              <div
                className="enter-up enter-up-8 grid grid-cols-1 sm:grid-cols-2 gap-4"
                style={{ animationDuration: '220ms', animationDelay: '120ms' }}
              >
                <div>
                  <label htmlFor="contact-name" className="block text-[10px] font-bold uppercase text-foreground mb-1">Họ và tên</label>
                  {user ? (
                    <input
                      id="contact-name"
                      key="user-name"
                      type="text"
                      name="name"
                      value={user.name || ''}
                      readOnly
                      className="w-full px-3 py-2 border border-border rounded-[8px] bg-secondary text-muted-foreground text-xs cursor-not-allowed"
                    />
                  ) : (
                    <input
                      id="contact-name"
                      key="guest-name"
                      required
                      type="text"
                      name="name"
                      autoComplete="name"
                      placeholder="Nhập họ và tên"
                      className="w-full px-3 py-2 border border-border rounded-[8px] bg-background text-foreground text-xs focus:outline-none focus:border-primary transition-colors"
                    />
                  )}
                </div>
                <div>
                  <label htmlFor="contact-email" className="block text-[10px] font-bold uppercase text-foreground mb-1">Email</label>
                  {user ? (
                    <input
                      id="contact-email"
                      key="user-email"
                      type="email"
                      name="email"
                      value={user.email || ''}
                      readOnly
                      className="w-full px-3 py-2 border border-border rounded-[8px] bg-secondary text-muted-foreground text-xs cursor-not-allowed"
                    />
                  ) : (
                    <input
                      id="contact-email"
                      key="guest-email"
                      required
                      type="email"
                      name="email"
                      autoComplete="email"
                      placeholder="email@example.com"
                      className="w-full px-3 py-2 border border-border rounded-[8px] bg-background text-foreground text-xs focus:outline-none focus:border-primary transition-colors"
                    />
                  )}
                </div>
              </div>
              <div
                className="enter-up enter-up-8"
                style={{ animationDuration: '220ms', animationDelay: '160ms' }}
              >
                <label htmlFor="contact-message" className="block text-[10px] font-bold uppercase text-foreground mb-1">Tin nhắn</label>
                <div className="relative">
                  <textarea
                    id="contact-message"
                    required
                    name="message"
                    rows={4}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    onFocus={() => setIsMessageFocused(true)}
                    onBlur={() => setIsMessageFocused(false)}
                    aria-label="Tin nhắn"
                    placeholder={isMessageFocused ? "Nhập tin nhắn…" : undefined}
                    className="w-full px-3 py-2 border border-border rounded-[8px] bg-background text-foreground text-xs focus:outline-none focus:border-primary transition-colors resize-none placeholder:text-muted-foreground/60"
                  />
                  <TypewriterPlaceholder
                    visible={!message && !isMessageFocused}
                    className="left-3 top-2.5 items-start text-xs pointer-events-none"
                    placeholders={[
                      'Bạn cần hỗ trợ gì?',
                      'Góp ý về truyện hoặc tính năng…',
                      'Mô tả lỗi bạn gặp khi đọc…',
                    ]}
                  />
                </div>
              </div>
              <motion.div
                className="enter-up"
                style={{ animationDuration: '220ms', animationDelay: '200ms' }}
                whileTap={isSending ? undefined : { scale: 0.985 }}
              >
                <Button type="submit" disabled={isSending} className="w-full h-9 rounded-[8px] bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-bold disabled:opacity-50 transition-colors">
                  {isSending ? 'Đang gửi…' : 'Gửi tin nhắn'}
                </Button>
              </motion.div>
            </form>
          </section>
        </div>
      </main>

    </div>
  );
}

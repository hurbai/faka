import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sun, Moon, Lock } from 'lucide-react';
import { BrandLogo } from '../../components/ui/BrandLogo';
import { apiRequest, ApiError } from '../../lib/api';
import type { AdminProfile } from '../../types/api';
import { useToast } from '../../components/ui/Toast';

export const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('faka_admin_theme') === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    root.removeAttribute('data-ui-preset');
    root.classList.toggle('dark', isDark);
    try {
      localStorage.setItem('faka_admin_theme', isDark ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [isDark]);

  // If already logged in, redirect straight to /admin
  useEffect(() => {
    apiRequest<AdminProfile>('/api/v1/admin/me')
      .then(() => navigate('/admin', { replace: true }))
      .catch(() => {
        // stay on login
      });
  }, [navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!username.trim() || !password) {
      setErrorMsg('请输入管理员账号与密码');
      return;
    }
    setSubmitting(true);
    try {
      const profile = await apiRequest<AdminProfile>('/api/v1/admin/login', {
        method: 'POST',
        body: JSON.stringify({ username: username.trim(), password }),
      });
      showToast(
        profile.must_change_password ? '登录成功，请尽快修改初始密码' : '欢迎回到管理控制台',
        'success'
      );
      navigate('/admin', { replace: true });
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : '登录失败，请检查账号或密码';
      setErrorMsg(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="w-full min-h-screen flex flex-col justify-between px-4 py-6"
      style={{ backgroundColor: 'var(--ui-bg)', color: 'var(--ui-fg)' }}
    >
      <div className="flex items-center justify-between max-w-full">
        <a href="/" className="inline-flex items-center">
          <BrandLogo name="大灰发卡" size="md" />
        </a>
        <button
          type="button"
          onClick={() => setIsDark((d) => !d)}
          className="w-9 h-9 rounded-[10px] flex items-center justify-center transition-colors cursor-pointer"
          style={{
            border: '1px solid var(--ui-border-strong)',
            backgroundColor: 'var(--ui-surface)',
            color: 'var(--ui-fg-secondary)',
          }}
          aria-label="切换主题"
        >
          {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </div>

      <div className="flex-1 flex items-center justify-center py-8">
        <div
          className="w-full max-w-[400px] rounded-[20px] p-7 sm:p-8"
          style={{
            backgroundColor: 'var(--ui-surface)',
            border: '1px solid var(--ui-border)',
            boxShadow: 'var(--ui-shadow-md)',
          }}
        >
          <div className="mb-6">
            <div
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12px] font-medium mb-3"
              style={{
                backgroundColor: 'var(--ui-accent-wash)',
                color: 'var(--ui-accent-fg)',
              }}
            >
              <Lock className="w-3 h-3" />
              管理员控制台
            </div>
            <h1 className="ui-serif text-[24px] font-semibold leading-snug" style={{ color: 'var(--ui-fg)' }}>
              登录后台
            </h1>
            <p className="text-[13px] mt-1.5" style={{ color: 'var(--ui-fg-muted)' }}>
              连续 5 次密码错误将自动锁定 15 分钟，所有关键操作均记录审计日志。
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="admin-username"
                className="block text-[13px] font-medium mb-1.5"
                style={{ color: 'var(--ui-fg-secondary)' }}
              >
                管理员账号
              </label>
              <input
                id="admin-username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="ui-input w-full h-[40px] px-3.5 text-[14px]"
                placeholder="请输入账号"
              />
            </div>

            <div>
              <label
                htmlFor="admin-password"
                className="block text-[13px] font-medium mb-1.5"
                style={{ color: 'var(--ui-fg-secondary)' }}
              >
                登录密码
              </label>
              <input
                id="admin-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="ui-input w-full h-[40px] px-3.5 text-[14px]"
                placeholder="请输入密码"
              />
            </div>

            {errorMsg && (
              <div
                className="px-3.5 py-2.5 rounded-[10px] text-[13px]"
                style={{
                  backgroundColor: 'var(--ui-danger-subtle)',
                  color: 'var(--ui-danger)',
                  border: '1px solid var(--ui-danger-border)',
                }}
              >
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || !username.trim() || !password}
              className="w-full h-[42px] rounded-[12px] text-[14px] font-medium transition-colors cursor-pointer disabled:cursor-not-allowed mt-2"
              style={{
                backgroundColor:
                  username.trim() && password ? 'var(--ui-primary)' : 'var(--ui-disabled-bg)',
                color:
                  username.trim() && password ? 'var(--ui-fg-on-primary)' : 'var(--ui-disabled-fg)',
              }}
            >
              {submitting ? '正在验证…' : '登录控制台'}
            </button>
          </form>
        </div>
      </div>

      <div className="text-center text-[12px]" style={{ color: 'var(--ui-fg-faint)' }}>
        大灰发卡 · 轻量化安全自动发卡系统
      </div>
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, RefreshCw, Shield } from 'lucide-react';
import { apiRequest, formatDateTime } from '../../lib/api';
import type { AdminPaymentsResponse, PaymentConfigItem } from '../../types/api';
import { useToast } from '../../components/ui/Toast';
import { SaveButton, StatusBadge, ToggleSwitch } from '../components/AdminUI';

interface AlipayForm {
  enabled: boolean;
  app_id: string;
  private_key: string;
  alipay_public_key: string;
  notify_base_url: string;
  sandbox: boolean;
}

interface EpayForm {
  enabled: boolean;
  gateway_url: string;
  pid: string;
  key: string;
  mode: 'submit' | 'mapi';
  channels: string[];
}

interface MockForm {
  enabled: boolean;
}

const EPAY_CHANNELS = [
  { id: 'alipay', label: '支付宝' },
  { id: 'wxpay', label: '微信支付' },
  { id: 'qqpay', label: 'QQ 钱包' },
];

function strVal(obj: Record<string, unknown> | undefined, key: string): string {
  const v = obj?.[key];
  return typeof v === 'string' ? v : '';
}

function boolVal(obj: Record<string, unknown> | undefined, key: string): boolean {
  return Boolean(obj?.[key]);
}

function strArrVal(obj: Record<string, unknown> | undefined, key: string, fallback: string[]): string[] {
  const v = obj?.[key];
  if (Array.isArray(v)) {
    return v.filter((x): x is string => typeof x === 'string');
  }
  return fallback;
}

export const PaymentsPage: React.FC = () => {
  const { showToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [mockEnvEnabled, setMockEnvEnabled] = useState(false);
  const [providersMap, setProvidersMap] = useState<Record<string, PaymentConfigItem>>({});

  // Alipay F2F form
  const [alipay, setAlipay] = useState<AlipayForm>({
    enabled: false,
    app_id: '',
    private_key: '',
    alipay_public_key: '',
    notify_base_url: '',
    sandbox: false,
  });
  const [initialAlipay, setInitialAlipay] = useState<AlipayForm>(alipay);
  const [savingAlipay, setSavingAlipay] = useState(false);

  // Epay form
  const [epay, setEpay] = useState<EpayForm>({
    enabled: false,
    gateway_url: '',
    pid: '',
    key: '',
    mode: 'submit',
    channels: ['alipay', 'wxpay'],
  });
  const [initialEpay, setInitialEpay] = useState<EpayForm>(epay);
  const [savingEpay, setSavingEpay] = useState(false);

  // Mock form
  const [mock, setMock] = useState<MockForm>({ enabled: false });
  const [initialMock, setInitialMock] = useState<MockForm>(mock);
  const [savingMock, setSavingMock] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<AdminPaymentsResponse>('/api/v1/admin/payments');
      setMockEnvEnabled(Boolean(res.mock_env_enabled));
      const map: Record<string, PaymentConfigItem> = {};
      (res.providers || []).forEach((p) => {
        map[p.provider] = p;
      });
      setProvidersMap(map);

      const ali = map.alipay_f2f;
      const aliForm: AlipayForm = {
        enabled: Boolean(ali?.enabled),
        app_id: strVal(ali?.config, 'app_id'),
        private_key: '',
        alipay_public_key: strVal(ali?.config, 'alipay_public_key'),
        notify_base_url: strVal(ali?.config, 'notify_base_url'),
        sandbox: boolVal(ali?.config, 'sandbox'),
      };
      setAlipay(aliForm);
      setInitialAlipay(aliForm);

      const ep = map.epay;
      const epMode = strVal(ep?.config, 'mode') === 'mapi' ? 'mapi' : 'submit';
      const epForm: EpayForm = {
        enabled: Boolean(ep?.enabled),
        gateway_url: strVal(ep?.config, 'gateway_url'),
        pid: strVal(ep?.config, 'pid'),
        key: '',
        mode: epMode,
        channels: strArrVal(ep?.config, 'channels', ['alipay', 'wxpay']),
      };
      setEpay(epForm);
      setInitialEpay(epForm);

      const mk = map.mock;
      const mkForm: MockForm = { enabled: Boolean(mk?.enabled) };
      setMock(mkForm);
      setInitialMock(mkForm);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '加载支付配置失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    load();
  }, [load]);

  const alipayDirty = useMemo(
    () => JSON.stringify(alipay) !== JSON.stringify(initialAlipay),
    [alipay, initialAlipay]
  );
  const epayDirty = useMemo(
    () => JSON.stringify(epay) !== JSON.stringify(initialEpay),
    [epay, initialEpay]
  );
  const mockDirty = useMemo(
    () => JSON.stringify(mock) !== JSON.stringify(initialMock),
    [mock, initialMock]
  );

  const saveAlipay = async () => {
    setSavingAlipay(true);
    try {
      const secrets: Record<string, string> = {};
      if (alipay.private_key.trim()) {
        secrets.private_key = alipay.private_key.trim();
      }
      await apiRequest('/api/v1/admin/payments/alipay_f2f', {
        method: 'PUT',
        body: JSON.stringify({
          enabled: alipay.enabled,
          config: {
            app_id: alipay.app_id.trim(),
            alipay_public_key: alipay.alipay_public_key.trim(),
            notify_base_url: alipay.notify_base_url.trim(),
            sandbox: alipay.sandbox,
          },
          secrets,
        }),
      });
      showToast('支付宝当面付配置已保存', 'success');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存支付宝配置失败', 'error');
    } finally {
      setSavingAlipay(false);
    }
  };

  const saveEpay = async () => {
    setSavingEpay(true);
    try {
      const secrets: Record<string, string> = {};
      if (epay.key.trim()) {
        secrets.key = epay.key.trim();
      }
      await apiRequest('/api/v1/admin/payments/epay', {
        method: 'PUT',
        body: JSON.stringify({
          enabled: epay.enabled,
          config: {
            gateway_url: epay.gateway_url.trim(),
            pid: epay.pid.trim(),
            mode: epay.mode,
            channels: epay.channels,
          },
          secrets,
        }),
      });
      showToast('易支付配置已保存', 'success');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存易支付配置失败', 'error');
    } finally {
      setSavingEpay(false);
    }
  };

  const saveMock = async () => {
    setSavingMock(true);
    try {
      await apiRequest('/api/v1/admin/payments/mock', {
        method: 'PUT',
        body: JSON.stringify({
          enabled: mock.enabled,
          config: {},
          secrets: {},
        }),
      });
      showToast('模拟支付配置已保存', 'success');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存模拟支付配置失败', 'error');
    } finally {
      setSavingMock(false);
    }
  };

  const toggleEpayChannel = (ch: string) => {
    setEpay((prev) => {
      const exists = prev.channels.includes(ch);
      const next = exists ? prev.channels.filter((c) => c !== ch) : [...prev.channels, ch];
      return { ...prev, channels: next };
    });
  };

  const hasAlipayPrivateKey = Boolean(providersMap.alipay_f2f?.secret_fields?.private_key);
  const hasEpayKey = Boolean(providersMap.epay?.secret_fields?.key);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="ui-serif text-[24px] sm:text-[26px] font-semibold" style={{ color: 'var(--ui-fg)' }}>
            支付配置
          </h1>
          <p className="text-[13px] mt-1" style={{ color: 'var(--ui-fg-muted)' }}>
            商户私钥与密钥均以 AES-256-GCM 加密存储，编辑时密钥栏留空将自动保留原有密钥。
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1.5 h-[36px] px-3.5 rounded-[10px] text-[13px] font-medium cursor-pointer"
          style={{
            border: '1px solid var(--ui-border-strong)',
            backgroundColor: 'var(--ui-surface)',
            color: 'var(--ui-fg)',
          }}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          刷新
        </button>
      </div>

      {/* 1. Alipay F2F */}
      <section
        className="rounded-[18px] overflow-hidden"
        style={{
          backgroundColor: 'var(--ui-surface)',
          border: '1px solid var(--ui-border)',
        }}
      >
        <div
          className="px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3"
          style={{ borderBottom: '1px solid var(--ui-border)' }}
        >
          <div className="flex items-center gap-2.5">
            <h2 className="ui-serif text-[17px] font-semibold" style={{ color: 'var(--ui-fg)' }}>
              支付宝当面付
            </h2>
            <span className="ui-mono text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
              alipay_f2f
            </span>
            <StatusBadge
              tone={alipay.enabled ? 'success' : 'neutral'}
              label={alipay.enabled ? '已启用' : '未启用'}
              dot
            />
          </div>
          <div className="flex items-center gap-3">
            {providersMap.alipay_f2f?.updated_at && (
              <span className="text-[12px] ui-tabular hidden sm:inline" style={{ color: 'var(--ui-fg-faint)' }}>
                更新于 {formatDateTime(providersMap.alipay_f2f.updated_at)}
              </span>
            )}
            <ToggleSwitch
              checked={alipay.enabled}
              onChange={(v) => setAlipay({ ...alipay, enabled: v })}
              label="启用支付宝当面付"
            />
          </div>
        </div>

        <div className="p-5 sm:p-6 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                应用 AppID
              </label>
              <input
                type="text"
                value={alipay.app_id}
                onChange={(e) => setAlipay({ ...alipay, app_id: e.target.value })}
                className="ui-input ui-mono w-full h-[38px] px-3 text-[13px]"
                placeholder="202100..."
              />
            </div>
            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                回调基础地址 (Notify Base URL)
              </label>
              <input
                type="url"
                value={alipay.notify_base_url}
                onChange={(e) => setAlipay({ ...alipay, notify_base_url: e.target.value })}
                className="ui-input ui-mono w-full h-[38px] px-3 text-[13px]"
                placeholder="https://shop.example.com"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[13px] font-medium" style={{ color: 'var(--ui-fg-secondary)' }}>
                应用私钥 (RSA2 PKCS1/PKCS8)
              </label>
              {hasAlipayPrivateKey && (
                <span className="inline-flex items-center gap-1 text-[12px]" style={{ color: 'var(--ui-success)' }}>
                  <Shield className="w-3 h-3" />
                  已加密保存
                </span>
              )}
            </div>
            <textarea
              rows={3}
              value={alipay.private_key}
              onChange={(e) => setAlipay({ ...alipay, private_key: e.target.value })}
              className="ui-input ui-mono w-full px-3 py-2 text-[12.5px] resize-y"
              placeholder={
                hasAlipayPrivateKey
                  ? '••••••••（已加密存储，留空则保留原私钥；粘贴新私钥可覆盖）'
                  : '粘贴支付宝应用私钥'
              }
            />
          </div>

          <div>
            <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
              支付宝公钥 (Alipay Public Key)
            </label>
            <textarea
              rows={3}
              value={alipay.alipay_public_key}
              onChange={(e) => setAlipay({ ...alipay, alipay_public_key: e.target.value })}
              className="ui-input ui-mono w-full px-3 py-2 text-[12.5px] resize-y"
              placeholder="粘贴支付宝平台公钥（用于异步通知验签）"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <div className="flex items-center gap-3">
              <ToggleSwitch
                checked={alipay.sandbox}
                onChange={(v) => setAlipay({ ...alipay, sandbox: v })}
                label="沙箱模式"
              />
              <span className="text-[13px]" style={{ color: 'var(--ui-fg-secondary)' }}>
                沙箱测试环境 (Sandbox)
              </span>
            </div>
            <SaveButton dirty={alipayDirty} saving={savingAlipay} onClick={saveAlipay} label="保存当面付配置" />
          </div>
        </div>
      </section>

      {/* 2. Epay */}
      <section
        className="rounded-[18px] overflow-hidden"
        style={{
          backgroundColor: 'var(--ui-surface)',
          border: '1px solid var(--ui-border)',
        }}
      >
        <div
          className="px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3"
          style={{ borderBottom: '1px solid var(--ui-border)' }}
        >
          <div className="flex items-center gap-2.5">
            <h2 className="ui-serif text-[17px] font-semibold" style={{ color: 'var(--ui-fg)' }}>
              彩虹易支付
            </h2>
            <span className="ui-mono text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
              epay
            </span>
            <StatusBadge
              tone={epay.enabled ? 'success' : 'neutral'}
              label={epay.enabled ? '已启用' : '未启用'}
              dot
            />
          </div>
          <ToggleSwitch
            checked={epay.enabled}
            onChange={(v) => setEpay({ ...epay, enabled: v })}
            label="启用易支付"
          />
        </div>

        <div className="p-5 sm:p-6 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                易支付网关地址 (Gateway URL)
              </label>
              <input
                type="url"
                value={epay.gateway_url}
                onChange={(e) => setEpay({ ...epay, gateway_url: e.target.value })}
                className="ui-input ui-mono w-full h-[38px] px-3 text-[13px]"
                placeholder="https://pay.example.com"
              />
            </div>
            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                商户 ID (PID)
              </label>
              <input
                type="text"
                value={epay.pid}
                onChange={(e) => setEpay({ ...epay, pid: e.target.value })}
                className="ui-input ui-mono w-full h-[38px] px-3 text-[13px]"
                placeholder="1001"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-[13px] font-medium" style={{ color: 'var(--ui-fg-secondary)' }}>
                  商户密钥 (Merchant Key)
                </label>
                {hasEpayKey && (
                  <span className="inline-flex items-center gap-1 text-[12px]" style={{ color: 'var(--ui-success)' }}>
                    <Shield className="w-3 h-3" />
                    已加密保存
                  </span>
                )}
              </div>
              <input
                type="password"
                value={epay.key}
                onChange={(e) => setEpay({ ...epay, key: e.target.value })}
                className="ui-input ui-mono w-full h-[38px] px-3 text-[13px]"
                placeholder={
                  hasEpayKey ? '••••••••（留空保留原密钥）' : '输入易支付商户密钥'
                }
              />
            </div>

            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                接口调用模式
              </label>
              <div
                className="inline-flex items-center p-0.5 rounded-[10px] h-[38px]"
                style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
              >
                {(['submit', 'mapi'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setEpay({ ...epay, mode: m })}
                    className="px-4 h-[34px] rounded-[8px] text-[13px] font-medium cursor-pointer transition-colors"
                    style={{
                      backgroundColor: epay.mode === m ? 'var(--ui-surface)' : 'transparent',
                      color: epay.mode === m ? 'var(--ui-fg)' : 'var(--ui-fg-muted)',
                      boxShadow: epay.mode === m ? 'var(--ui-shadow-xs)' : 'none',
                    }}
                  >
                    {m === 'submit' ? '页面跳转 (submit)' : 'API 直连 (mapi)'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-[13px] font-medium mb-2" style={{ color: 'var(--ui-fg-secondary)' }}>
              开放子渠道
            </label>
            <div className="flex flex-wrap gap-2.5">
              {EPAY_CHANNELS.map((ch) => {
                const checked = epay.channels.includes(ch.id);
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => toggleEpayChannel(ch.id)}
                    className="h-[34px] px-3.5 rounded-[10px] text-[13px] font-medium cursor-pointer transition-colors"
                    style={{
                      backgroundColor: checked ? 'var(--ui-accent-wash)' : 'var(--ui-bg-subtle)',
                      color: checked ? 'var(--ui-accent-fg)' : 'var(--ui-fg-secondary)',
                      border: checked
                        ? '1px solid var(--ui-focus-border)'
                        : '1px solid transparent',
                    }}
                  >
                    {checked ? '✓ ' : ''}
                    {ch.label} ({ch.id})
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <SaveButton dirty={epayDirty} saving={savingEpay} onClick={saveEpay} label="保存易支付配置" />
          </div>
        </div>
      </section>

      {/* 3. Mock Payment */}
      <section
        className="rounded-[18px] overflow-hidden"
        style={{
          backgroundColor: 'var(--ui-surface)',
          border: '1px solid var(--ui-border)',
        }}
      >
        <div
          className="px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3"
          style={{ borderBottom: '1px solid var(--ui-border)' }}
        >
          <div className="flex items-center gap-2.5">
            <h2 className="ui-serif text-[17px] font-semibold" style={{ color: 'var(--ui-fg)' }}>
              测试模拟支付
            </h2>
            <span className="ui-mono text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
              mock
            </span>
            <StatusBadge
              tone={mock.enabled && mockEnvEnabled ? 'warning' : 'neutral'}
              label={mock.enabled && mockEnvEnabled ? '测试生效中' : '已关闭'}
              dot
            />
          </div>
          <ToggleSwitch
            checked={mock.enabled}
            onChange={(v) => setMock({ enabled: v })}
            label="启用模拟支付"
          />
        </div>

        <div className="p-5 sm:p-6 space-y-4">
          {!mockEnvEnabled && (
            <div
              className="p-3.5 rounded-[12px] flex items-start gap-2.5 text-[13px]"
              style={{
                backgroundColor: 'var(--ui-warning-subtle)',
                color: 'var(--ui-warning)',
              }}
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                环境变量 <code className="ui-mono font-semibold">FAKA_ENABLE_MOCK_PAY=true</code> 未开启。为防止生产环境误开零元发卡，即使此处开启开关，模拟支付接口仍会返回 403 拒绝调用。
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13px]" style={{ color: 'var(--ui-fg-muted)' }}>
              仅用于本地开发与上线前全链路冒烟测试，生产部署请务必保持关闭。
            </p>
            <SaveButton dirty={mockDirty} saving={savingMock} onClick={saveMock} label="保存模拟支付配置" />
          </div>
        </div>
      </section>
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, RefreshCw, Shield, ShieldCheck } from 'lucide-react';
import { apiRequest, formatDateTime } from '../../lib/api';
import type { AdminPaymentsResponse, PaymentConfigItem } from '../../types/api';
import { useToast } from '../../components/ui/Toast';
import {
  CopyMonoText,
  EmptyState,
  Modal,
  SaveButton,
  StatusBadge,
  ToggleSwitch,
} from '../components/AdminUI';

type ProviderKey = 'alipay_f2f' | 'epay' | 'mock';
type ChannelTypeFilter = 'all' | 'official' | 'gateway' | 'test';
type InteractionFilter = 'all' | 'qrcode' | 'redirect' | 'mock';
type StatusFilter = 'all' | 'enabled' | 'disabled';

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
  { id: 'wxpay', label: '微信' },
  { id: 'qqpay', label: 'QQ 钱包' },
];

const EPAY_CHANNEL_LABEL: Record<string, string> = {
  alipay: '支付宝',
  wxpay: '微信',
  qqpay: 'QQ 钱包',
};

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

  // Filter state
  const [typeFilter, setTypeFilter] = useState<ChannelTypeFilter>('all');
  const [interactionFilter, setInteractionFilter] = useState<InteractionFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  // Active modal provider
  const [activeProvider, setActiveProvider] = useState<ProviderKey | null>(null);
  const [saving, setSaving] = useState(false);

  // Forms
  const [alipay, setAlipay] = useState<AlipayForm>({
    enabled: false,
    app_id: '',
    private_key: '',
    alipay_public_key: '',
    notify_base_url: '',
    sandbox: false,
  });
  const [initialAlipay, setInitialAlipay] = useState<AlipayForm>(alipay);

  const [epay, setEpay] = useState<EpayForm>({
    enabled: false,
    gateway_url: '',
    pid: '',
    key: '',
    mode: 'submit',
    channels: ['alipay', 'wxpay'],
  });
  const [initialEpay, setInitialEpay] = useState<EpayForm>(epay);

  const [mock, setMock] = useState<MockForm>({ enabled: false });
  const [initialMock, setInitialMock] = useState<MockForm>(mock);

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

  const openModal = (provider: ProviderKey) => {
    setAlipay(initialAlipay);
    setEpay(initialEpay);
    setMock(initialMock);
    setActiveProvider(provider);
  };

  const isDirty = useMemo(() => {
    if (activeProvider === 'alipay_f2f') {
      return JSON.stringify(alipay) !== JSON.stringify(initialAlipay);
    }
    if (activeProvider === 'epay') {
      return JSON.stringify(epay) !== JSON.stringify(initialEpay);
    }
    if (activeProvider === 'mock') {
      return JSON.stringify(mock) !== JSON.stringify(initialMock);
    }
    return false;
  }, [activeProvider, alipay, initialAlipay, epay, initialEpay, mock, initialMock]);

  const handleSave = async () => {
    if (!activeProvider) return;
    setSaving(true);
    try {
      if (activeProvider === 'alipay_f2f') {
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
      } else if (activeProvider === 'epay') {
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
      } else if (activeProvider === 'mock') {
        await apiRequest('/api/v1/admin/payments/mock', {
          method: 'PUT',
          body: JSON.stringify({
            enabled: mock.enabled,
            config: {},
            secrets: {},
          }),
        });
        showToast('模拟支付配置已保存', 'success');
      }
      setActiveProvider(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存支付配置失败', 'error');
    } finally {
      setSaving(false);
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

  const rows = useMemo(() => {
    const aliItem = providersMap.alipay_f2f;
    const epItem = providersMap.epay;
    const mkItem = providersMap.mock;
    const epChannels = strArrVal(epItem?.config, 'channels', ['alipay', 'wxpay']);
    const epMode = strVal(epItem?.config, 'mode') === 'mapi' ? 'mapi' : 'submit';

    const list = [
      {
        id: 1,
        key: 'alipay_f2f' as ProviderKey,
        name: aliItem?.display_name || '支付宝当面付',
        channelType: 'official' as const,
        typePrimary: '官方直连',
        typeSecondary: '支付宝',
        interactionKey: 'qrcode' as const,
        interactionLabel: '二维码',
        credentialTone: hasAlipayPrivateKey ? ('success' as const) : ('neutral' as const),
        credentialLabel: hasAlipayPrivateKey ? '已加密存储' : '待配置密钥',
        enabled: Boolean(aliItem?.enabled),
      },
      {
        id: 2,
        key: 'epay' as ProviderKey,
        name: epItem?.display_name || '易支付',
        channelType: 'gateway' as const,
        typePrimary: '聚合网关',
        typeSecondary:
          epChannels.length > 0
            ? epChannels.map((c) => EPAY_CHANNEL_LABEL[c] || c).join(' · ')
            : '未选子渠道',
        interactionKey: 'redirect' as const,
        interactionLabel: epMode === 'mapi' ? '接口直连' : '页面跳转',
        credentialTone: hasEpayKey ? ('success' as const) : ('neutral' as const),
        credentialLabel: hasEpayKey ? '已加密存储' : '待配置密钥',
        enabled: Boolean(epItem?.enabled),
      },
      {
        id: 3,
        key: 'mock' as ProviderKey,
        name: mkItem?.display_name || '测试模拟支付',
        channelType: 'test' as const,
        typePrimary: '测试通道',
        typeSecondary: '本地调试',
        interactionKey: 'mock' as const,
        interactionLabel: '模拟支付',
        credentialTone: mockEnvEnabled ? ('success' as const) : ('warning' as const),
        credentialLabel: mockEnvEnabled ? '环境变量已开启' : '环境变量未开启',
        enabled: Boolean(mkItem?.enabled),
      },
    ];

    return list.filter((r) => {
      if (typeFilter !== 'all' && r.channelType !== typeFilter) return false;
      if (interactionFilter !== 'all' && r.interactionKey !== interactionFilter) return false;
      if (statusFilter === 'enabled' && !r.enabled) return false;
      if (statusFilter === 'disabled' && r.enabled) return false;
      return true;
    });
  }, [providersMap, hasAlipayPrivateKey, hasEpayKey, mockEnvEnabled, typeFilter, interactionFilter, statusFilter]);

  const activeItem = activeProvider ? providersMap[activeProvider] : undefined;
  const activeTitle =
    activeProvider === 'alipay_f2f'
      ? activeItem?.display_name || '支付宝当面付'
      : activeProvider === 'epay'
        ? activeItem?.display_name || '易支付'
        : activeProvider === 'mock'
          ? activeItem?.display_name || '测试模拟支付'
          : '支付配置';

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-1">
        <h1 className="ui-serif text-[24px] sm:text-[26px] font-semibold" style={{ color: 'var(--ui-fg)' }}>
          支付配置
        </h1>
        <span
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12.5px] font-medium"
          style={{
            backgroundColor: 'var(--ui-success-subtle)',
            color: 'var(--ui-success)',
          }}
        >
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
          AES-256-GCM 密钥加密
        </span>
      </div>

      {/* Filter Toolbar Card */}
      <section
        className="rounded-[14px] p-3.5 flex flex-wrap items-center justify-between gap-3"
        style={{
          backgroundColor: 'var(--ui-surface)',
          border: '1px solid var(--ui-border)',
          boxShadow: 'var(--ui-shadow-xs)',
        }}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as ChannelTypeFilter)}
            aria-label="按通道类型筛选"
            className="ui-input h-[36px] px-3 text-[13px] min-w-[132px]"
          >
            <option value="all">全部通道类型</option>
            <option value="official">官方直连</option>
            <option value="gateway">聚合网关</option>
            <option value="test">本地测试</option>
          </select>

          <select
            value={interactionFilter}
            onChange={(e) => setInteractionFilter(e.target.value as InteractionFilter)}
            aria-label="按交互方式筛选"
            className="ui-input h-[36px] px-3 text-[13px] min-w-[132px]"
          >
            <option value="all">全部交互方式</option>
            <option value="qrcode">二维码</option>
            <option value="redirect">页面跳转</option>
            <option value="mock">模拟支付</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            aria-label="按状态筛选"
            className="ui-input h-[36px] px-3 text-[13px] min-w-[116px]"
          >
            <option value="all">全部状态</option>
            <option value="enabled">启用</option>
            <option value="disabled">停用</option>
          </select>
        </div>

        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1.5 h-[36px] px-3.5 rounded-[10px] text-[13px] font-medium cursor-pointer disabled:opacity-50"
          style={{
            border: '1px solid var(--ui-border-strong)',
            backgroundColor: 'var(--ui-surface)',
            color: 'var(--ui-fg)',
          }}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          刷新
        </button>
      </section>

      {/* Structured Payment Providers Table Card */}
      <section
        className="rounded-[16px] overflow-hidden"
        style={{
          backgroundColor: 'var(--ui-surface)',
          border: '1px solid var(--ui-border)',
          boxShadow: 'var(--ui-shadow-xs)',
        }}
      >
        {rows.length === 0 ? (
          <EmptyState
            title="没有匹配的支付通道"
            description="可重置上方筛选条件查看全部支付通道。"
            action={
              <button
                type="button"
                onClick={() => {
                  setTypeFilter('all');
                  setInteractionFilter('all');
                  setStatusFilter('all');
                }}
                className="h-[34px] px-3.5 rounded-[10px] text-[13px] font-medium cursor-pointer"
                style={{
                  border: '1px solid var(--ui-border-strong)',
                  color: 'var(--ui-fg)',
                }}
              >
                重置筛选
              </button>
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left border-collapse">
                <thead>
                  <tr
                    className="text-[12px] font-medium tracking-wide"
                    style={{
                      backgroundColor: 'var(--ui-bg-subtle)',
                      color: 'var(--ui-fg-muted)',
                      borderBottom: '1px solid var(--ui-border)',
                    }}
                  >
                    <th className="py-3 px-5 font-medium w-[100px]">ID</th>
                    <th className="py-3 px-4 font-medium">名称</th>
                    <th className="py-3 px-4 font-medium">类型</th>
                    <th className="py-3 px-4 font-medium w-[120px]">交互</th>
                    <th className="py-3 px-4 font-medium w-[150px]">安全凭证</th>
                    <th className="py-3 px-4 font-medium w-[100px]">状态</th>
                    <th className="py-3 px-5 font-medium text-right w-[110px]">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--ui-border)' }}>
                  {rows.map((row) => (
                    <tr key={row.key} className="text-[13.5px]" style={{ borderColor: 'var(--ui-border)' }}>
                      <td className="py-4 px-5" style={{ color: 'var(--ui-fg-muted)' }}>
                        <CopyMonoText value={row.key} display={`#${row.id}`} />
                      </td>
                      <td className="py-4 px-4">
                        <div className="font-semibold" style={{ color: 'var(--ui-fg)' }}>
                          {row.name}
                        </div>
                        <div className="ui-mono text-[11.5px] mt-0.5" style={{ color: 'var(--ui-fg-muted)' }}>
                          {row.key}
                        </div>
                      </td>
                      <td className="py-4 px-4">
                        <div className="font-medium text-[13px]" style={{ color: 'var(--ui-fg)' }}>
                          {row.typePrimary}
                        </div>
                        <div className="text-[12px] mt-0.5" style={{ color: 'var(--ui-fg-muted)' }}>
                          {row.typeSecondary}
                        </div>
                      </td>
                      <td className="py-4 px-4 text-[13px]" style={{ color: 'var(--ui-fg-secondary)' }}>
                        {row.interactionLabel}
                      </td>
                      <td className="py-4 px-4">
                        <StatusBadge
                          tone={row.credentialTone}
                          label={row.credentialLabel}
                          dot={row.credentialTone === 'success'}
                        />
                      </td>
                      <td className="py-4 px-4">
                        <StatusBadge
                          tone={row.enabled ? 'success' : 'neutral'}
                          label={row.enabled ? '启用' : '停用'}
                        />
                      </td>
                      <td className="py-4 px-5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openModal(row.key)}
                          className="inline-flex items-center justify-center h-[32px] px-3 rounded-[10px] text-[12.5px] font-medium cursor-pointer"
                          style={{
                            border: '1px solid var(--ui-border-strong)',
                            backgroundColor: 'var(--ui-surface)',
                            color: 'var(--ui-fg)',
                          }}
                        >
                          编辑
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Table Footer */}
            <div
              className="px-5 py-3.5 text-[12.5px] ui-tabular"
              style={{
                borderTop: '1px solid var(--ui-border)',
                color: 'var(--ui-fg-muted)',
              }}
            >
              共 {rows.length} 条记录，当前第 1/1 页
            </div>
          </>
        )}
      </section>

      {/* Centered Provider Configuration Modal (Explicit Close Only) */}
      <Modal
        open={Boolean(activeProvider)}
        onClose={() => setActiveProvider(null)}
        title={`编辑配置 · ${activeTitle}`}
        subtitle={
          activeItem?.updated_at
            ? `${activeProvider} · 上次更新于 ${formatDateTime(activeItem.updated_at)}`
            : activeProvider || undefined
        }
        width={620}
        footer={
          <>
            <span className="text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
              敏感密钥采用 AES-256-GCM 加密保存
            </span>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setActiveProvider(null)}
                className="h-[38px] px-3.5 rounded-[10px] text-[13.5px] font-medium cursor-pointer"
                style={{ color: 'var(--ui-fg-secondary)' }}
              >
                取消
              </button>
              <SaveButton dirty={isDirty} saving={saving} onClick={handleSave} label="保存配置" />
            </div>
          </>
        }
      >
        {/* Alipay F2F Form */}
        {activeProvider === 'alipay_f2f' && (
          <div className="space-y-4">
            <div
              className="flex items-center justify-between py-3 px-3.5 rounded-[12px]"
              style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
            >
              <div>
                <div className="text-[13.5px] font-medium" style={{ color: 'var(--ui-fg)' }}>
                  启用支付宝当面付
                </div>
                <div className="text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
                  开启后买家下单时可选择支付宝扫码支付
                </div>
              </div>
              <ToggleSwitch
                checked={alipay.enabled}
                onChange={(v) => setAlipay({ ...alipay, enabled: v })}
                label="启用支付宝当面付"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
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

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2.5">
                <ToggleSwitch
                  checked={alipay.sandbox}
                  onChange={(v) => setAlipay({ ...alipay, sandbox: v })}
                  label="沙箱模式"
                />
                <span className="text-[13px]" style={{ color: 'var(--ui-fg-secondary)' }}>
                  沙箱测试环境 (Sandbox)
                </span>
              </div>
              <span className="text-[11.5px] ui-mono" style={{ color: 'var(--ui-fg-muted)' }}>
                回调：/api/v1/payments/notify/alipay_f2f
              </span>
            </div>
          </div>
        )}

        {/* Epay Form */}
        {activeProvider === 'epay' && (
          <div className="space-y-4">
            <div
              className="flex items-center justify-between py-3 px-3.5 rounded-[12px]"
              style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
            >
              <div>
                <div className="text-[13.5px] font-medium" style={{ color: 'var(--ui-fg)' }}>
                  启用易支付
                </div>
                <div className="text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
                  支持按需开启支付宝、微信支付、QQ 钱包子渠道
                </div>
              </div>
              <ToggleSwitch
                checked={epay.enabled}
                onChange={(v) => setEpay({ ...epay, enabled: v })}
                label="启用易支付"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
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
                placeholder={hasEpayKey ? '••••••••（留空保留原密钥）' : '输入易支付商户密钥'}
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
                    {m === 'submit' ? '页面跳转 (submit)' : '接口直连 (mapi)'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[13px] font-medium mb-2" style={{ color: 'var(--ui-fg-secondary)' }}>
                开放子渠道
              </label>
              <div className="flex flex-wrap gap-2">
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

            <div className="text-[11.5px] ui-mono pt-1" style={{ color: 'var(--ui-fg-muted)' }}>
              异步回调：/api/v1/payments/notify/epay · 同步跳转：/api/v1/payments/return/epay
            </div>
          </div>
        )}

        {/* Mock Payment Form */}
        {activeProvider === 'mock' && (
          <div className="space-y-4">
            <div
              className="flex items-center justify-between py-3 px-3.5 rounded-[12px]"
              style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
            >
              <div>
                <div className="text-[13.5px] font-medium" style={{ color: 'var(--ui-fg)' }}>
                  启用测试模拟支付
                </div>
                <div className="text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
                  允许买家在收银台一键模拟支付成功以验证自动发卡链路
                </div>
              </div>
              <ToggleSwitch
                checked={mock.enabled}
                onChange={(v) => setMock({ enabled: v })}
                label="启用模拟支付"
              />
            </div>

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

            <p className="text-[13px]" style={{ color: 'var(--ui-fg-muted)' }}>
              仅用于本地开发与上线前全链路冒烟测试，生产部署请务必保持关闭。
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ImagePlus, Pencil, Shield, ShieldCheck, Trash2 } from 'lucide-react';
import { apiRequest, formatDateTime } from '../../lib/api';
import type { AdminPaymentsResponse, PaymentConfigItem } from '../../types/api';
import { useToast } from '../../components/ui/Toast';
import {
  CopyMonoText,
  Modal,
  SaveButton,
  SegmentedTabs,
  StatusBadge,
  TableCard,
  TagChip,
  ToggleSwitch,
} from '../components/AdminUI';

type ProviderKey = 'alipay_f2f' | 'epay' | 'usdt' | 'binance_pay' | 'mock';

interface AlipayForm {
  enabled: boolean;
  display_name: string;
  icon_url: string;
  fee_rate_percent: string;
  fee_fixed_yuan: string;
  min_amount_yuan: string;
  max_amount_yuan: string;
  app_id: string;
  private_key: string;
  alipay_public_key: string;
  notify_base_url: string;
  sandbox: boolean;
}

interface EpayForm {
  enabled: boolean;
  display_name: string;
  icon_url: string;
  fee_rate_percent: string;
  fee_fixed_yuan: string;
  min_amount_yuan: string;
  max_amount_yuan: string;
  gateway_url: string;
  pid: string;
  key: string;
  mode: 'submit' | 'mapi';
  channels: string[];
}

interface UsdtForm {
  enabled: boolean;
  display_name: string;
  icon_url: string;
  fee_rate_percent: string;
  fee_fixed_yuan: string;
  min_amount_yuan: string;
  max_amount_yuan: string;
  cny_rate: string;
  enable_trc20: boolean;
  trc20_address: string;
  enable_bep20: boolean;
  bep20_address: string;
  trongrid_api_key: string;
  bscscan_api_key: string;
}

interface BinancePayForm {
  enabled: boolean;
  display_name: string;
  icon_url: string;
  fee_rate_percent: string;
  fee_fixed_yuan: string;
  min_amount_yuan: string;
  max_amount_yuan: string;
  cny_rate: string;
  binance_uid: string;
  qr_image: string;
  api_base_url: string;
  api_key: string;
  api_secret: string;
}

interface MockForm {
  enabled: boolean;
  display_name: string;
  icon_url: string;
  fee_rate_percent: string;
  fee_fixed_yuan: string;
  min_amount_yuan: string;
  max_amount_yuan: string;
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

function numVal(obj: Record<string, unknown> | undefined, key: string): number {
  const v = obj?.[key];
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim()) {
    const n = Number(v.trim());
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function feeRateInputVal(obj: Record<string, unknown> | undefined): string {
  const v = numVal(obj, 'fee_rate_percent');
  return v > 0 ? String(v) : '';
}

function feeFixedYuanInputVal(obj: Record<string, unknown> | undefined): string {
  const fen = numVal(obj, 'fee_fixed_fen');
  return fen > 0 ? (fen / 100).toFixed(2) : '';
}

function fenToYuanInputVal(obj: Record<string, unknown> | undefined, key: string): string {
  const fen = numVal(obj, key);
  return fen > 0 ? (fen / 100).toFixed(2) : '';
}

function formatChannelFee(ratePercent: number, fixedFen: number): string {
  const parts: string[] = [];
  if (ratePercent > 0) {
    parts.push(`${ratePercent.toFixed(2)}%`);
  }
  if (fixedFen > 0) {
    parts.push(`¥${(fixedFen / 100).toFixed(2)}`);
  }
  return parts.length > 0 ? parts.join(' + ') : '免手续费';
}

function parseFeeAndLimitsConfig(
  rateStr: string,
  fixedYuanStr: string,
  minYuanStr: string,
  maxYuanStr: string
):
  | {
      ok: true;
      fee_rate_percent: number;
      fee_fixed_fen: number;
      min_amount_fen: number;
      max_amount_fen: number;
    }
  | { ok: false; error: string } {
  const rate = rateStr.trim() ? Number(rateStr.trim()) : 0;
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
    return { ok: false, error: '百分比手续费必须在 0 到 100 之间' };
  }
  const fixedYuan = fixedYuanStr.trim() ? Number(fixedYuanStr.trim()) : 0;
  if (!Number.isFinite(fixedYuan) || fixedYuan < 0) {
    return { ok: false, error: '固定手续费不能为负数' };
  }
  const minYuan = minYuanStr.trim() ? Number(minYuanStr.trim()) : 0;
  if (!Number.isFinite(minYuan) || minYuan < 0) {
    return { ok: false, error: '单笔最低金额不能为负数' };
  }
  const maxYuan = maxYuanStr.trim() ? Number(maxYuanStr.trim()) : 0;
  if (!Number.isFinite(maxYuan) || maxYuan < 0) {
    return { ok: false, error: '单笔最高限额不能为负数' };
  }
  const minFen = Math.round(minYuan * 100);
  const maxFen = Math.round(maxYuan * 100);
  if (minFen > 0 && maxFen > 0 && maxFen < minFen) {
    return { ok: false, error: '单笔最高限额不能小于单笔最低金额' };
  }
  return {
    ok: true,
    fee_rate_percent: Number(rate.toFixed(4)),
    fee_fixed_fen: Math.round(fixedYuan * 100),
    min_amount_fen: minFen,
    max_amount_fen: maxFen,
  };
}

function rateVal(obj: Record<string, unknown> | undefined, key: string, fallback: string): string {
  const v = obj?.[key];
  if (typeof v === 'number' && !Number.isNaN(v) && v > 0) return String(v);
  if (typeof v === 'string' && v.trim()) return v.trim();
  return fallback;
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

function isProviderConfigured(
  provider: ProviderKey,
  item: PaymentConfigItem | undefined,
  mockEnvEnabled: boolean
): { ok: boolean; reason?: string } {
  if (provider === 'alipay_f2f') {
    const hasAppId = Boolean(strVal(item?.config, 'app_id').trim());
    const hasPrivateKey = Boolean(item?.secret_fields?.private_key);
    const hasPublicKey = Boolean(
      strVal(item?.config, 'alipay_public_key').trim() || item?.secret_fields?.alipay_public_key
    );
    if (!hasAppId || !hasPrivateKey || !hasPublicKey) {
      return { ok: false, reason: '支付宝当面付尚未填写 AppID、应用私钥或支付宝公钥' };
    }
    return { ok: true };
  }
  if (provider === 'epay') {
    const hasGateway = Boolean(strVal(item?.config, 'gateway_url').trim());
    const hasPid = Boolean(strVal(item?.config, 'pid').trim());
    const hasKey = Boolean(item?.secret_fields?.key || item?.secret_fields?.merchant_key);
    if (!hasGateway || !hasPid || !hasKey) {
      return { ok: false, reason: '易支付尚未填写网关地址、商户 ID 或商户密钥' };
    }
    return { ok: true };
  }
  if (provider === 'usdt') {
    const hasTrc20 =
      boolVal(item?.config, 'enable_trc20') && Boolean(strVal(item?.config, 'trc20_address').trim());
    const hasBep20 =
      boolVal(item?.config, 'enable_bep20') && Boolean(strVal(item?.config, 'bep20_address').trim());
    if (!hasTrc20 && !hasBep20) {
      return { ok: false, reason: 'USDT 链上收款尚未启用并填写至少一个收款网络地址' };
    }
    return { ok: true };
  }
  if (provider === 'binance_pay') {
    const hasUid = Boolean(strVal(item?.config, 'binance_uid').trim());
    const hasApiKey = Boolean(item?.secret_fields?.api_key);
    const hasApiSecret = Boolean(item?.secret_fields?.api_secret);
    if (!hasUid || !hasApiKey || !hasApiSecret) {
      return { ok: false, reason: '币安站内转账尚未填写收款 UID 或只读 API 密钥' };
    }
    return { ok: true };
  }
  if (provider === 'mock') {
    if (!mockEnvEnabled) {
      return { ok: false, reason: '环境变量 FAKA_ENABLE_MOCK_PAY=true 未开启' };
    }
    return { ok: true };
  }
  return { ok: true };
}

export const PaymentsPage: React.FC = () => {
  const { showToast } = useToast();
  const [mockEnvEnabled, setMockEnvEnabled] = useState(false);
  const [providersMap, setProvidersMap] = useState<Record<string, PaymentConfigItem>>({});

  // Active modal provider
  const [activeProvider, setActiveProvider] = useState<ProviderKey | null>(null);
  const [saving, setSaving] = useState(false);
  const [togglingProvider, setTogglingProvider] = useState<ProviderKey | null>(null);

  // Forms
  const [alipay, setAlipay] = useState<AlipayForm>({
    enabled: false,
    display_name: '支付宝当面付',
    icon_url: '',
    fee_rate_percent: '',
    fee_fixed_yuan: '',
    min_amount_yuan: '',
    max_amount_yuan: '',
    app_id: '',
    private_key: '',
    alipay_public_key: '',
    notify_base_url: '',
    sandbox: false,
  });
  const [initialAlipay, setInitialAlipay] = useState<AlipayForm>(alipay);

  const [epay, setEpay] = useState<EpayForm>({
    enabled: false,
    display_name: '易支付',
    icon_url: '',
    fee_rate_percent: '',
    fee_fixed_yuan: '',
    min_amount_yuan: '',
    max_amount_yuan: '',
    gateway_url: '',
    pid: '',
    key: '',
    mode: 'submit',
    channels: ['alipay', 'wxpay'],
  });
  const [initialEpay, setInitialEpay] = useState<EpayForm>(epay);

  const [usdt, setUsdt] = useState<UsdtForm>({
    enabled: false,
    display_name: 'USDT 链上收款',
    icon_url: '',
    fee_rate_percent: '',
    fee_fixed_yuan: '',
    min_amount_yuan: '',
    max_amount_yuan: '',
    cny_rate: '7.25',
    enable_trc20: true,
    trc20_address: '',
    enable_bep20: false,
    bep20_address: '',
    trongrid_api_key: '',
    bscscan_api_key: '',
  });
  const [initialUsdt, setInitialUsdt] = useState<UsdtForm>(usdt);

  const [binancePay, setBinancePay] = useState<BinancePayForm>({
    enabled: false,
    display_name: '币安站内转账',
    icon_url: '',
    fee_rate_percent: '',
    fee_fixed_yuan: '',
    min_amount_yuan: '',
    max_amount_yuan: '',
    cny_rate: '7.25',
    binance_uid: '',
    qr_image: '',
    api_base_url: 'https://api.binance.com',
    api_key: '',
    api_secret: '',
  });
  const [initialBinancePay, setInitialBinancePay] = useState<BinancePayForm>(binancePay);
  const [uploadingQr, setUploadingQr] = useState(false);
  const qrFileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadingIcon, setUploadingIcon] = useState(false);
  const iconFileInputRef = useRef<HTMLInputElement | null>(null);

  const [mock, setMock] = useState<MockForm>({
    enabled: false,
    display_name: '测试模拟支付',
    icon_url: '',
    fee_rate_percent: '',
    fee_fixed_yuan: '',
    min_amount_yuan: '',
    max_amount_yuan: '',
  });
  const [initialMock, setInitialMock] = useState<MockForm>(mock);

  const load = useCallback(async () => {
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
        display_name: ali?.display_name || '支付宝当面付',
        icon_url: strVal(ali?.config, 'icon_url'),
        fee_rate_percent: feeRateInputVal(ali?.config),
        fee_fixed_yuan: feeFixedYuanInputVal(ali?.config),
        min_amount_yuan: fenToYuanInputVal(ali?.config, 'min_amount_fen'),
        max_amount_yuan: fenToYuanInputVal(ali?.config, 'max_amount_fen'),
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
        display_name: ep?.display_name || '易支付',
        icon_url: strVal(ep?.config, 'icon_url'),
        fee_rate_percent: feeRateInputVal(ep?.config),
        fee_fixed_yuan: feeFixedYuanInputVal(ep?.config),
        min_amount_yuan: fenToYuanInputVal(ep?.config, 'min_amount_fen'),
        max_amount_yuan: fenToYuanInputVal(ep?.config, 'max_amount_fen'),
        gateway_url: strVal(ep?.config, 'gateway_url'),
        pid: strVal(ep?.config, 'pid'),
        key: '',
        mode: epMode,
        channels: strArrVal(ep?.config, 'channels', ['alipay', 'wxpay']),
      };
      setEpay(epForm);
      setInitialEpay(epForm);

      const us = map.usdt;
      const usForm: UsdtForm = {
        enabled: Boolean(us?.enabled),
        display_name: us?.display_name || 'USDT 链上收款',
        icon_url: strVal(us?.config, 'icon_url'),
        fee_rate_percent: feeRateInputVal(us?.config),
        fee_fixed_yuan: feeFixedYuanInputVal(us?.config),
        min_amount_yuan: fenToYuanInputVal(us?.config, 'min_amount_fen'),
        max_amount_yuan: fenToYuanInputVal(us?.config, 'max_amount_fen'),
        cny_rate: rateVal(us?.config, 'cny_rate', '7.25'),
        enable_trc20: boolVal(us?.config, 'enable_trc20'),
        trc20_address: strVal(us?.config, 'trc20_address'),
        enable_bep20: boolVal(us?.config, 'enable_bep20'),
        bep20_address: strVal(us?.config, 'bep20_address'),
        trongrid_api_key: '',
        bscscan_api_key: '',
      };
      setUsdt(usForm);
      setInitialUsdt(usForm);

      const bp = map.binance_pay;
      const bpForm: BinancePayForm = {
        enabled: Boolean(bp?.enabled),
        display_name: bp?.display_name || '币安站内转账',
        icon_url: strVal(bp?.config, 'icon_url'),
        fee_rate_percent: feeRateInputVal(bp?.config),
        fee_fixed_yuan: feeFixedYuanInputVal(bp?.config),
        min_amount_yuan: fenToYuanInputVal(bp?.config, 'min_amount_fen'),
        max_amount_yuan: fenToYuanInputVal(bp?.config, 'max_amount_fen'),
        cny_rate: rateVal(bp?.config, 'cny_rate', '7.25'),
        binance_uid: strVal(bp?.config, 'binance_uid'),
        qr_image: strVal(bp?.config, 'qr_image'),
        api_base_url: strVal(bp?.config, 'api_base_url') || 'https://api.binance.com',
        api_key: '',
        api_secret: '',
      };
      setBinancePay(bpForm);
      setInitialBinancePay(bpForm);

      const mk = map.mock;
      const mkForm: MockForm = {
        enabled: Boolean(mk?.enabled),
        display_name: mk?.display_name || '测试模拟支付',
        icon_url: strVal(mk?.config, 'icon_url'),
        fee_rate_percent: feeRateInputVal(mk?.config),
        fee_fixed_yuan: feeFixedYuanInputVal(mk?.config),
        min_amount_yuan: fenToYuanInputVal(mk?.config, 'min_amount_fen'),
        max_amount_yuan: fenToYuanInputVal(mk?.config, 'max_amount_fen'),
      };
      setMock(mkForm);
      setInitialMock(mkForm);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '加载支付配置失败', 'error');
    }
  }, [showToast]);

  useEffect(() => {
    load();
  }, [load]);

  const openModal = (provider: ProviderKey) => {
    setAlipay(initialAlipay);
    setEpay(initialEpay);
    setUsdt(initialUsdt);
    setBinancePay(initialBinancePay);
    setMock(initialMock);
    setActiveProvider(provider);
  };

  const handleUploadQrImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      showToast('图片大小不能超过 5MB', 'error');
      return;
    }
    const formData = new FormData();
    formData.append('file', file);
    setUploadingQr(true);
    try {
      const res = await apiRequest<{ url: string }>('/api/v1/admin/uploads/image', {
        method: 'POST',
        body: formData,
      });
      if (res?.url) {
        setBinancePay((prev) => ({ ...prev, qr_image: res.url }));
        showToast('收款码图片上传成功', 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '图片上传失败', 'error');
    } finally {
      setUploadingQr(false);
    }
  };

  const handleUploadIconImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeProvider) return;
    if (file.size > 5 * 1024 * 1024) {
      showToast('图标大小不能超过 5MB', 'error');
      return;
    }
    const formData = new FormData();
    formData.append('file', file);
    setUploadingIcon(true);
    try {
      const res = await apiRequest<{ url: string }>('/api/v1/admin/uploads/image', {
        method: 'POST',
        body: formData,
      });
      if (res?.url) {
        const nextUrl = res.url;
        if (activeProvider === 'alipay_f2f') {
          setAlipay((prev) => ({ ...prev, icon_url: nextUrl }));
        } else if (activeProvider === 'epay') {
          setEpay((prev) => ({ ...prev, icon_url: nextUrl }));
        } else if (activeProvider === 'usdt') {
          setUsdt((prev) => ({ ...prev, icon_url: nextUrl }));
        } else if (activeProvider === 'binance_pay') {
          setBinancePay((prev) => ({ ...prev, icon_url: nextUrl }));
        } else if (activeProvider === 'mock') {
          setMock((prev) => ({ ...prev, icon_url: nextUrl }));
        }
        showToast('图标上传成功', 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '图标上传失败', 'error');
    } finally {
      setUploadingIcon(false);
    }
  };

  const isDirty = useMemo(() => {
    if (activeProvider === 'alipay_f2f') {
      return JSON.stringify(alipay) !== JSON.stringify(initialAlipay);
    }
    if (activeProvider === 'epay') {
      return JSON.stringify(epay) !== JSON.stringify(initialEpay);
    }
    if (activeProvider === 'usdt') {
      return JSON.stringify(usdt) !== JSON.stringify(initialUsdt);
    }
    if (activeProvider === 'binance_pay') {
      return JSON.stringify(binancePay) !== JSON.stringify(initialBinancePay);
    }
    if (activeProvider === 'mock') {
      return JSON.stringify(mock) !== JSON.stringify(initialMock);
    }
    return false;
  }, [
    activeProvider,
    alipay,
    initialAlipay,
    epay,
    initialEpay,
    usdt,
    initialUsdt,
    binancePay,
    initialBinancePay,
    mock,
    initialMock,
  ]);

  const handleSave = async () => {
    if (!activeProvider) return;
    setSaving(true);
    try {
      if (activeProvider === 'alipay_f2f') {
        const fee = parseFeeAndLimitsConfig(
          alipay.fee_rate_percent,
          alipay.fee_fixed_yuan,
          alipay.min_amount_yuan,
          alipay.max_amount_yuan
        );
        if (!fee.ok) {
          showToast(fee.error, 'error');
          setSaving(false);
          return;
        }
        const secrets: Record<string, string> = {};
        if (alipay.private_key.trim()) {
          secrets.private_key = alipay.private_key.trim();
        }
        await apiRequest('/api/v1/admin/payments/alipay_f2f', {
          method: 'PUT',
          body: JSON.stringify({
            display_name: alipay.display_name.trim(),
            enabled: alipay.enabled,
            config: {
              icon_url: alipay.icon_url.trim(),
              fee_rate_percent: fee.fee_rate_percent,
              fee_fixed_fen: fee.fee_fixed_fen,
              min_amount_fen: fee.min_amount_fen,
              max_amount_fen: fee.max_amount_fen,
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
        const fee = parseFeeAndLimitsConfig(
          epay.fee_rate_percent,
          epay.fee_fixed_yuan,
          epay.min_amount_yuan,
          epay.max_amount_yuan
        );
        if (!fee.ok) {
          showToast(fee.error, 'error');
          setSaving(false);
          return;
        }
        const secrets: Record<string, string> = {};
        if (epay.key.trim()) {
          secrets.key = epay.key.trim();
        }
        await apiRequest('/api/v1/admin/payments/epay', {
          method: 'PUT',
          body: JSON.stringify({
            display_name: epay.display_name.trim(),
            enabled: epay.enabled,
            config: {
              icon_url: epay.icon_url.trim(),
              fee_rate_percent: fee.fee_rate_percent,
              fee_fixed_fen: fee.fee_fixed_fen,
              min_amount_fen: fee.min_amount_fen,
              max_amount_fen: fee.max_amount_fen,
              gateway_url: epay.gateway_url.trim(),
              pid: epay.pid.trim(),
              mode: epay.mode,
              channels: epay.channels,
            },
            secrets,
          }),
        });
        showToast('易支付配置已保存', 'success');
      } else if (activeProvider === 'usdt') {
        const fee = parseFeeAndLimitsConfig(
          usdt.fee_rate_percent,
          usdt.fee_fixed_yuan,
          usdt.min_amount_yuan,
          usdt.max_amount_yuan
        );
        if (!fee.ok) {
          showToast(fee.error, 'error');
          setSaving(false);
          return;
        }
        const rateStr = usdt.cny_rate.trim() || '7.25';
        const rateNum = Number(rateStr);
        if (Number.isNaN(rateNum) || rateNum <= 0) {
          showToast('请输入有效的人民币汇率（大于 0）', 'error');
          setSaving(false);
          return;
        }
        const secrets: Record<string, string> = {};
        if (usdt.trongrid_api_key.trim()) {
          secrets.trongrid_api_key = usdt.trongrid_api_key.trim();
        }
        if (usdt.bscscan_api_key.trim()) {
          secrets.bscscan_api_key = usdt.bscscan_api_key.trim();
        }
        await apiRequest('/api/v1/admin/payments/usdt', {
          method: 'PUT',
          body: JSON.stringify({
            display_name: usdt.display_name.trim(),
            enabled: usdt.enabled,
            config: {
              icon_url: usdt.icon_url.trim(),
              fee_rate_percent: fee.fee_rate_percent,
              fee_fixed_fen: fee.fee_fixed_fen,
              min_amount_fen: fee.min_amount_fen,
              max_amount_fen: fee.max_amount_fen,
              cny_rate: rateStr,
              enable_trc20: usdt.enable_trc20,
              trc20_address: usdt.trc20_address.trim(),
              enable_bep20: usdt.enable_bep20,
              bep20_address: usdt.bep20_address.trim(),
            },
            secrets,
          }),
        });
        showToast('USDT 链上收款配置已保存', 'success');
      } else if (activeProvider === 'binance_pay') {
        const fee = parseFeeAndLimitsConfig(
          binancePay.fee_rate_percent,
          binancePay.fee_fixed_yuan,
          binancePay.min_amount_yuan,
          binancePay.max_amount_yuan
        );
        if (!fee.ok) {
          showToast(fee.error, 'error');
          setSaving(false);
          return;
        }
        const rateStr = binancePay.cny_rate.trim() || '7.25';
        const rateNum = Number(rateStr);
        if (Number.isNaN(rateNum) || rateNum <= 0) {
          showToast('请输入有效的人民币汇率（大于 0）', 'error');
          setSaving(false);
          return;
        }
        const secrets: Record<string, string> = {};
        if (binancePay.api_key.trim()) {
          secrets.api_key = binancePay.api_key.trim();
        }
        if (binancePay.api_secret.trim()) {
          secrets.api_secret = binancePay.api_secret.trim();
        }
        await apiRequest('/api/v1/admin/payments/binance_pay', {
          method: 'PUT',
          body: JSON.stringify({
            display_name: binancePay.display_name.trim(),
            enabled: binancePay.enabled,
            config: {
              icon_url: binancePay.icon_url.trim(),
              fee_rate_percent: fee.fee_rate_percent,
              fee_fixed_fen: fee.fee_fixed_fen,
              min_amount_fen: fee.min_amount_fen,
              max_amount_fen: fee.max_amount_fen,
              cny_rate: rateStr,
              binance_uid: binancePay.binance_uid.trim(),
              qr_image: binancePay.qr_image.trim(),
              api_base_url: binancePay.api_base_url.trim() || 'https://api.binance.com',
            },
            secrets,
          }),
        });
        showToast('币安站内转账配置已保存', 'success');
      } else if (activeProvider === 'mock') {
        const fee = parseFeeAndLimitsConfig(
          mock.fee_rate_percent,
          mock.fee_fixed_yuan,
          mock.min_amount_yuan,
          mock.max_amount_yuan
        );
        if (!fee.ok) {
          showToast(fee.error, 'error');
          setSaving(false);
          return;
        }
        await apiRequest('/api/v1/admin/payments/mock', {
          method: 'PUT',
          body: JSON.stringify({
            display_name: mock.display_name.trim(),
            enabled: mock.enabled,
            config: {
              icon_url: mock.icon_url.trim(),
              fee_rate_percent: fee.fee_rate_percent,
              fee_fixed_fen: fee.fee_fixed_fen,
              min_amount_fen: fee.min_amount_fen,
              max_amount_fen: fee.max_amount_fen,
            },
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

  const handleQuickToggle = async (providerKey: ProviderKey, fallbackName: string, nextEnabled: boolean) => {
    if (togglingProvider === providerKey) return;
    const item = providersMap[providerKey];
    if (nextEnabled) {
      const check = isProviderConfigured(providerKey, item, mockEnvEnabled);
      if (!check.ok) {
        showToast(`${check.reason}，请先完善配置后再启用`, 'error');
        openModal(providerKey);
        return;
      }
    }
    const displayName = item?.display_name || fallbackName;
    setTogglingProvider(providerKey);
    try {
      await apiRequest(`/api/v1/admin/payments/${providerKey}`, {
        method: 'PUT',
        body: JSON.stringify({
          enabled: nextEnabled,
          display_name: displayName,
          config: item?.config || {},
          secrets: {},
        }),
      });
      showToast(`${nextEnabled ? '已启用' : '已停用'} ${displayName}`, 'success');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新支付通道状态失败', 'error');
    } finally {
      setTogglingProvider(null);
    }
  };

  const hasAlipayPrivateKey = Boolean(providersMap.alipay_f2f?.secret_fields?.private_key);
  const hasEpayKey = Boolean(providersMap.epay?.secret_fields?.key);
  const hasTrongridKey = Boolean(providersMap.usdt?.secret_fields?.trongrid_api_key);
  const hasBscscanKey = Boolean(providersMap.usdt?.secret_fields?.bscscan_api_key);
  const hasUsdtNodeKey = hasTrongridKey || hasBscscanKey;
  const hasBinanceApiKey = Boolean(providersMap.binance_pay?.secret_fields?.api_key);
  const hasBinanceApiSecret = Boolean(providersMap.binance_pay?.secret_fields?.api_secret);
  const hasBinanceSecrets = hasBinanceApiKey && hasBinanceApiSecret;

  const rows = useMemo(() => {
    const aliItem = providersMap.alipay_f2f;
    const epItem = providersMap.epay;
    const usItem = providersMap.usdt;
    const bpItem = providersMap.binance_pay;
    const mkItem = providersMap.mock;
    const epChannels = strArrVal(epItem?.config, 'channels', ['alipay', 'wxpay']);
    const epMode = strVal(epItem?.config, 'mode') === 'mapi' ? 'mapi' : 'submit';
    const usdtNetworks = [
      boolVal(usItem?.config, 'enable_trc20') ? 'TRC20' : '',
      boolVal(usItem?.config, 'enable_bep20') ? 'BEP20' : '',
    ].filter(Boolean);

    return [
      {
        id: 1,
        key: 'alipay_f2f' as ProviderKey,
        name: aliItem?.display_name || '支付宝当面付',
        iconUrl: strVal(aliItem?.config, 'icon_url'),
        typePrimary: '官方直连',
        typeSecondary: '支付宝',
        interactionLabel: '二维码',
        feeLabel: formatChannelFee(
          numVal(aliItem?.config, 'fee_rate_percent'),
          numVal(aliItem?.config, 'fee_fixed_fen')
        ),
        credentialTone: hasAlipayPrivateKey ? ('success' as const) : ('neutral' as const),
        credentialLabel: hasAlipayPrivateKey ? '已加密存储' : '待配置密钥',
        enabled: Boolean(aliItem?.enabled),
      },
      {
        id: 2,
        key: 'epay' as ProviderKey,
        name: epItem?.display_name || '易支付',
        iconUrl: strVal(epItem?.config, 'icon_url'),
        typePrimary: '聚合网关',
        typeSecondary:
          epChannels.length > 0
            ? epChannels.map((c) => EPAY_CHANNEL_LABEL[c] || c).join(' · ')
            : '未选子渠道',
        interactionLabel: epMode === 'mapi' ? '接口直连' : '页面跳转',
        feeLabel: formatChannelFee(
          numVal(epItem?.config, 'fee_rate_percent'),
          numVal(epItem?.config, 'fee_fixed_fen')
        ),
        credentialTone: hasEpayKey ? ('success' as const) : ('neutral' as const),
        credentialLabel: hasEpayKey ? '已加密存储' : '待配置密钥',
        enabled: Boolean(epItem?.enabled),
      },
      {
        id: 3,
        key: 'usdt' as ProviderKey,
        name: usItem?.display_name || 'USDT 链上收款',
        iconUrl: strVal(usItem?.config, 'icon_url'),
        typePrimary: '链上直收',
        typeSecondary: usdtNetworks.length > 0 ? usdtNetworks.join(' · ') : '未选网络',
        interactionLabel: '链上二维码',
        feeLabel: formatChannelFee(
          numVal(usItem?.config, 'fee_rate_percent'),
          numVal(usItem?.config, 'fee_fixed_fen')
        ),
        credentialTone: hasUsdtNodeKey ? ('success' as const) : ('neutral' as const),
        credentialLabel: hasUsdtNodeKey ? '已配节点密钥' : '公开地址',
        enabled: Boolean(usItem?.enabled),
      },
      {
        id: 4,
        key: 'binance_pay' as ProviderKey,
        name: bpItem?.display_name || '币安站内转账',
        iconUrl: strVal(bpItem?.config, 'icon_url'),
        typePrimary: '个人只读 API',
        typeSecondary: '0 手续费秒到',
        interactionLabel: '币安转账',
        feeLabel: formatChannelFee(
          numVal(bpItem?.config, 'fee_rate_percent'),
          numVal(bpItem?.config, 'fee_fixed_fen')
        ),
        credentialTone: hasBinanceSecrets ? ('success' as const) : ('neutral' as const),
        credentialLabel: hasBinanceSecrets ? '已加密存储' : '待配置密钥',
        enabled: Boolean(bpItem?.enabled),
      },
      {
        id: 5,
        key: 'mock' as ProviderKey,
        name: mkItem?.display_name || '测试模拟支付',
        iconUrl: strVal(mkItem?.config, 'icon_url'),
        typePrimary: '测试通道',
        typeSecondary: '本地调试',
        interactionLabel: '模拟支付',
        feeLabel: formatChannelFee(
          numVal(mkItem?.config, 'fee_rate_percent'),
          numVal(mkItem?.config, 'fee_fixed_fen')
        ),
        credentialTone: mockEnvEnabled ? ('success' as const) : ('warning' as const),
        credentialLabel: mockEnvEnabled ? '环境变量已开启' : '环境变量未开启',
        enabled: Boolean(mkItem?.enabled),
      },
    ];
  }, [
    providersMap,
    hasAlipayPrivateKey,
    hasEpayKey,
    hasUsdtNodeKey,
    hasBinanceSecrets,
    mockEnvEnabled,
  ]);

  const activeItem = activeProvider ? providersMap[activeProvider] : undefined;
  const activeTitle =
    activeProvider === 'alipay_f2f'
      ? activeItem?.display_name || '支付宝当面付'
      : activeProvider === 'epay'
        ? activeItem?.display_name || '易支付'
        : activeProvider === 'usdt'
          ? activeItem?.display_name || 'USDT 链上收款'
          : activeProvider === 'binance_pay'
            ? activeItem?.display_name || '币安站内转账'
            : activeProvider === 'mock'
              ? activeItem?.display_name || '测试模拟支付'
              : '支付配置';

  const renderBrandingFields = (
    displayName: string,
    onDisplayNameChange: (val: string) => void,
    iconUrl: string,
    onClearIcon: () => void,
    feeRatePercent: string,
    onFeeRateChange: (val: string) => void,
    feeFixedYuan: string,
    onFeeFixedChange: (val: string) => void,
    minAmountYuan: string,
    onMinAmountChange: (val: string) => void,
    maxAmountYuan: string,
    onMaxAmountChange: (val: string) => void,
    placeholder: string
  ) => (
    <div className="space-y-4">
      <div
        className="p-3.5 rounded-[12px] space-y-3.5"
        style={{
          border: '1px solid var(--ui-border)',
          backgroundColor: 'var(--ui-surface)',
        }}
      >
        <div>
          <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
            通道名称
          </label>
          <input
            type="text"
            value={displayName}
            onChange={(e) => onDisplayNameChange(e.target.value)}
            className="ui-input w-full h-[36px] px-3 text-[13px]"
            placeholder={placeholder}
          />
        </div>

        <div>
          <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
            前台图标（选填）
          </label>
          <div className="flex flex-wrap items-center gap-3">
            {iconUrl ? (
              <img
                src={iconUrl}
                alt="通道图标预览"
                className="w-9 h-9 rounded-[8px] object-contain p-1 shrink-0"
                style={{
                  border: '1px solid var(--ui-border-strong)',
                  backgroundColor: 'var(--ui-bg-subtle)',
                }}
              />
            ) : (
              <div
                className="w-9 h-9 rounded-[8px] flex items-center justify-center shrink-0 text-[10.5px]"
                style={{
                  border: '1px dashed var(--ui-border-strong)',
                  backgroundColor: 'var(--ui-bg-subtle)',
                  color: 'var(--ui-fg-muted)',
                }}
              >
                默认
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={uploadingIcon}
                onClick={() => iconFileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 h-[36px] px-3.5 rounded-[10px] text-[13px] font-medium cursor-pointer transition-colors hover:bg-[var(--ui-surface-hover)] disabled:opacity-60"
                style={{
                  border: '1px solid var(--ui-border-strong)',
                  backgroundColor: 'var(--ui-surface)',
                  color: 'var(--ui-fg)',
                }}
              >
                <ImagePlus className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                {uploadingIcon ? '上传中...' : iconUrl ? '更换图标' : '上传图标'}
              </button>
              {iconUrl && (
                <button
                  type="button"
                  onClick={onClearIcon}
                  className="inline-flex items-center justify-center gap-1.5 h-[36px] px-3 rounded-[10px] text-[13px] font-medium cursor-pointer transition-colors hover:bg-[var(--ui-surface-hover)]"
                  style={{
                    border: '1px solid var(--ui-border-strong)',
                    backgroundColor: 'var(--ui-surface)',
                    color: 'var(--ui-danger)',
                  }}
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                  移除
                </button>
              )}
            </div>
          </div>
          <p className="text-[11.5px] mt-1.5" style={{ color: 'var(--ui-fg-muted)' }}>
            显示在前台下单页支付方式左侧，留空则使用默认图标。
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div>
          <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
            百分比手续费 (%) (选填)
          </label>
          <input
            type="number"
            step="0.01"
            min="0"
            max="100"
            value={feeRatePercent}
            onChange={(e) => onFeeRateChange(e.target.value)}
            className="ui-input ui-mono w-full h-[36px] px-3 text-[13px]"
            placeholder="0"
          />
        </div>
        <div>
          <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
            固定手续费 (元) (选填)
          </label>
          <input
            type="number"
            step="0.01"
            min="0"
            value={feeFixedYuan}
            onChange={(e) => onFeeFixedChange(e.target.value)}
            className="ui-input ui-mono w-full h-[36px] px-3 text-[13px]"
            placeholder="0.00"
          />
        </div>
      </div>

      <div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
              单笔最低金额 (元) (选填)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={minAmountYuan}
              onChange={(e) => onMinAmountChange(e.target.value)}
              className="ui-input ui-mono w-full h-[36px] px-3 text-[13px]"
              placeholder="0 表示不限"
            />
          </div>
          <div>
            <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
              单笔最高限额 (元) (选填)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={maxAmountYuan}
              onChange={(e) => onMaxAmountChange(e.target.value)}
              className="ui-input ui-mono w-full h-[36px] px-3 text-[13px]"
              placeholder="0 表示不限"
            />
          </div>
        </div>
        <p className="text-[11.5px] mt-1.5" style={{ color: 'var(--ui-fg-muted)' }}>
          例如个人当面付可填 1000 或 2000，超出时前台自动拦截并引导切换通道
        </p>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1
            className="ui-serif text-[24px] sm:text-[26px] font-medium tracking-tight leading-tight"
            style={{ color: 'var(--ui-fg)' }}
          >
            支付配置
          </h1>
          <p className="text-[13px] mt-1" style={{ color: 'var(--ui-fg-muted)' }}>
            管理当面付、易支付、USDT 链上、币安转账与测试收款通道，敏感密钥全程加密托管。
          </p>
        </div>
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

      {/* Structured Payment Providers Table Card */}
      <TableCard>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] table-fixed text-left border-collapse">
            <thead>
              <tr
                className="h-[38px] text-[11px] font-medium tracking-wider"
                style={{
                  backgroundColor: 'var(--ui-bg-subtle)',
                  color: 'var(--ui-fg-muted)',
                  borderBottom: '1px solid var(--ui-border)',
                }}
              >
                <th className="px-4 font-medium w-[7%]">ID</th>
                <th className="px-4 font-medium w-[20%]">名称</th>
                <th className="px-4 font-medium w-[18%]">类型</th>
                <th className="px-4 font-medium w-[11%]">交互</th>
                <th className="px-4 font-medium w-[12%]">手续费</th>
                <th className="px-4 font-medium w-[13%]">安全凭证</th>
                <th className="px-4 font-medium w-[10%]">状态</th>
                <th className="px-4 font-medium text-right w-[9%]">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--ui-border)' }}>
              {rows.map((row) => (
                <tr
                  key={row.key}
                  className="text-[13.5px] transition-colors hover:bg-[var(--ui-surface-hover)]"
                  style={{ borderColor: 'var(--ui-border)' }}
                >
                  <td className="py-3.5 px-4" style={{ color: 'var(--ui-fg-muted)' }}>
                    <CopyMonoText value={row.key} display={`#${row.id}`} />
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {row.iconUrl && (
                        <img
                          src={row.iconUrl}
                          alt={row.name}
                          className="w-8 h-8 rounded-[8px] object-contain p-1 shrink-0"
                          style={{
                            border: '1px solid var(--ui-border)',
                            backgroundColor: 'var(--ui-bg-subtle)',
                          }}
                        />
                      )}
                      <div className="min-w-0">
                        <div className="font-medium truncate" style={{ color: 'var(--ui-fg)' }}>
                          {row.name}
                        </div>
                        <div className="ui-mono text-[11.5px] mt-0.5 truncate" style={{ color: 'var(--ui-fg-muted)' }}>
                          {row.key}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="flex items-center gap-2">
                      <TagChip label={row.typePrimary} />
                      <span className="text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
                        {row.typeSecondary}
                      </span>
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-[13px]" style={{ color: 'var(--ui-fg-secondary)' }}>
                    {row.interactionLabel}
                  </td>
                  <td
                    className="py-3.5 px-4 ui-mono ui-tabular text-[12.5px] whitespace-nowrap"
                    style={{
                      color: row.feeLabel === '免手续费' ? 'var(--ui-fg-muted)' : 'var(--ui-fg)',
                    }}
                  >
                    {row.feeLabel}
                  </td>
                  <td className="py-3.5 px-4">
                    <StatusBadge
                      tone={row.credentialTone}
                      label={row.credentialLabel}
                    />
                  </td>
                  <td className="py-3.5 px-4 whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <ToggleSwitch
                        checked={row.enabled}
                        disabled={togglingProvider === row.key}
                        onChange={(next) => handleQuickToggle(row.key, row.name, next)}
                        label={`切换 ${row.name} 启用状态`}
                      />
                      <span
                        className="text-[12px] font-medium"
                        style={{ color: row.enabled ? 'var(--ui-fg)' : 'var(--ui-fg-muted)' }}
                      >
                        {row.enabled ? '启用' : '停用'}
                      </span>
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => openModal(row.key)}
                      className="inline-flex items-center justify-center gap-1.5 h-[30px] px-2.5 rounded-[8px] text-[12px] font-medium transition-colors cursor-pointer hover:bg-[var(--ui-surface-hover)]"
                      style={{
                        border: '1px solid var(--ui-border-strong)',
                        backgroundColor: 'var(--ui-surface)',
                        color: 'var(--ui-fg)',
                      }}
                    >
                      <Pencil className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                      编辑
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </TableCard>
      <div className="mt-3 flex justify-end text-[12.5px] ui-tabular" style={{ color: 'var(--ui-fg-muted)' }}>
        共 {rows.length} 条 · 第 1 / 1 页
      </div>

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
        width={780}
        footer={
          <>
            <span className="text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
              敏感密钥采用 AES-256-GCM 加密保存
            </span>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setActiveProvider(null)}
                className="inline-flex items-center justify-center h-[36px] px-3.5 rounded-[10px] text-[13px] font-medium cursor-pointer hover:bg-[var(--ui-surface-hover)]"
                style={{
                  border: '1px solid var(--ui-border-strong)',
                  backgroundColor: 'var(--ui-surface)',
                  color: 'var(--ui-fg)',
                }}
              >
                取消
              </button>
              <SaveButton dirty={isDirty} saving={saving} onClick={handleSave} label="保存配置" />
            </div>
          </>
        }
      >
        {/* Hidden Shared Icon Upload Input */}
        <input
          ref={iconFileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          onChange={handleUploadIconImage}
          className="hidden"
        />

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

            {renderBrandingFields(
              alipay.display_name,
              (val) => setAlipay({ ...alipay, display_name: val }),
              alipay.icon_url,
              () => setAlipay((prev) => ({ ...prev, icon_url: '' })),
              alipay.fee_rate_percent,
              (val) => setAlipay({ ...alipay, fee_rate_percent: val }),
              alipay.fee_fixed_yuan,
              (val) => setAlipay({ ...alipay, fee_fixed_yuan: val }),
              alipay.min_amount_yuan,
              (val) => setAlipay({ ...alipay, min_amount_yuan: val }),
              alipay.max_amount_yuan,
              (val) => setAlipay({ ...alipay, max_amount_yuan: val }),
              '支付宝当面付'
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                  应用 AppID
                </label>
                <input
                  type="text"
                  value={alipay.app_id}
                  onChange={(e) => setAlipay({ ...alipay, app_id: e.target.value })}
                  className="ui-input ui-mono w-full h-[36px] px-3 text-[13px]"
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
                  className="ui-input ui-mono w-full h-[36px] px-3 text-[13px]"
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

            {renderBrandingFields(
              epay.display_name,
              (val) => setEpay({ ...epay, display_name: val }),
              epay.icon_url,
              () => setEpay((prev) => ({ ...prev, icon_url: '' })),
              epay.fee_rate_percent,
              (val) => setEpay({ ...epay, fee_rate_percent: val }),
              epay.fee_fixed_yuan,
              (val) => setEpay({ ...epay, fee_fixed_yuan: val }),
              epay.min_amount_yuan,
              (val) => setEpay({ ...epay, min_amount_yuan: val }),
              epay.max_amount_yuan,
              (val) => setEpay({ ...epay, max_amount_yuan: val }),
              '易支付'
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                  易支付网关地址 (Gateway URL)
                </label>
                <input
                  type="url"
                  value={epay.gateway_url}
                  onChange={(e) => setEpay({ ...epay, gateway_url: e.target.value })}
                  className="ui-input ui-mono w-full h-[36px] px-3 text-[13px]"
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
                  className="ui-input ui-mono w-full h-[36px] px-3 text-[13px]"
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
                className="ui-input ui-mono w-full h-[36px] px-3 text-[13px]"
                placeholder={hasEpayKey ? '••••••••（留空保留原密钥）' : '输入易支付商户密钥'}
              />
            </div>

            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                接口调用模式
              </label>
              <SegmentedTabs
                ariaLabel="易支付接口调用模式"
                value={epay.mode}
                onChange={(val) => setEpay({ ...epay, mode: val })}
                options={[
                  { value: 'submit', label: '页面跳转 (submit)' },
                  { value: 'mapi', label: '接口直连 (mapi)' },
                ]}
              />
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
                      className="h-[36px] px-3.5 rounded-[10px] text-[13px] font-medium cursor-pointer transition-colors"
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

        {/* USDT On-Chain Form */}
        {activeProvider === 'usdt' && (
          <div className="space-y-4">
            <div
              className="flex items-center justify-between py-3 px-3.5 rounded-[12px]"
              style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
            >
              <div>
                <div className="text-[13.5px] font-medium" style={{ color: 'var(--ui-fg)' }}>
                  启用通道
                </div>
                <div className="text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
                  开启后支持 TRC20 / BEP20 链上直收并自动轮询对账发卡
                </div>
              </div>
              <ToggleSwitch
                checked={usdt.enabled}
                onChange={(v) => setUsdt({ ...usdt, enabled: v })}
                label="启用 USDT 链上收款"
              />
            </div>

            {renderBrandingFields(
              usdt.display_name,
              (val) => setUsdt({ ...usdt, display_name: val }),
              usdt.icon_url,
              () => setUsdt((prev) => ({ ...prev, icon_url: '' })),
              usdt.fee_rate_percent,
              (val) => setUsdt({ ...usdt, fee_rate_percent: val }),
              usdt.fee_fixed_yuan,
              (val) => setUsdt({ ...usdt, fee_fixed_yuan: val }),
              usdt.min_amount_yuan,
              (val) => setUsdt({ ...usdt, min_amount_yuan: val }),
              usdt.max_amount_yuan,
              (val) => setUsdt({ ...usdt, max_amount_yuan: val }),
              'USDT 链上收款'
            )}

            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                人民币汇率（CNY / USDT）
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={usdt.cny_rate}
                onChange={(e) => setUsdt({ ...usdt, cny_rate: e.target.value })}
                className="ui-input ui-mono w-full h-[36px] px-3 text-[13px]"
                placeholder="7.25"
              />
              <p className="text-[11.5px] mt-1" style={{ color: 'var(--ui-fg-muted)' }}>
                下单时自动换算 USDT 并附加 4 位唯一尾数防撞单
              </p>
            </div>

            {/* TRC20 Network */}
            <div
              className="p-3.5 rounded-[12px] space-y-3"
              style={{
                border: '1px solid var(--ui-border)',
                backgroundColor: 'var(--ui-surface)',
              }}
            >
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[13px] font-medium" style={{ color: 'var(--ui-fg)' }}>
                    启用 TRC20
                  </div>
                  <div className="text-[11.5px]" style={{ color: 'var(--ui-fg-muted)' }}>
                    TRON 波场网络 USDT-TRC20
                  </div>
                </div>
                <ToggleSwitch
                  checked={usdt.enable_trc20}
                  onChange={(v) => setUsdt({ ...usdt, enable_trc20: v })}
                  label="启用 TRC20"
                />
              </div>
              <div>
                <label className="block text-[12.5px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                  TRC20 收款地址
                </label>
                <input
                  type="text"
                  value={usdt.trc20_address}
                  onChange={(e) => setUsdt({ ...usdt, trc20_address: e.target.value })}
                  className="ui-input ui-mono w-full h-[36px] px-3 text-[13px]"
                  placeholder="T 开头的波场 USDT 充币地址"
                />
              </div>
            </div>

            {/* BEP20 Network */}
            <div
              className="p-3.5 rounded-[12px] space-y-3"
              style={{
                border: '1px solid var(--ui-border)',
                backgroundColor: 'var(--ui-surface)',
              }}
            >
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[13px] font-medium" style={{ color: 'var(--ui-fg)' }}>
                    启用 BEP20
                  </div>
                  <div className="text-[11.5px]" style={{ color: 'var(--ui-fg-muted)' }}>
                    BNB Smart Chain 币安智能链 USDT-BEP20
                  </div>
                </div>
                <ToggleSwitch
                  checked={usdt.enable_bep20}
                  onChange={(v) => setUsdt({ ...usdt, enable_bep20: v })}
                  label="启用 BEP20"
                />
              </div>
              <div>
                <label className="block text-[12.5px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                  BEP20 收款地址
                </label>
                <input
                  type="text"
                  value={usdt.bep20_address}
                  onChange={(e) => setUsdt({ ...usdt, bep20_address: e.target.value })}
                  className="ui-input ui-mono w-full h-[36px] px-3 text-[13px]"
                  placeholder="0x 开头的币安智能链 USDT 充币地址"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[13px] font-medium" style={{ color: 'var(--ui-fg-secondary)' }}>
                    TronGrid API Key（选填）
                  </label>
                  {hasTrongridKey && (
                    <span className="inline-flex items-center gap-1 text-[11.5px]" style={{ color: 'var(--ui-success)' }}>
                      <Shield className="w-3 h-3" />
                      已保存
                    </span>
                  )}
                </div>
                <input
                  type="password"
                  value={usdt.trongrid_api_key}
                  onChange={(e) => setUsdt({ ...usdt, trongrid_api_key: e.target.value })}
                  className="ui-input ui-mono w-full h-[36px] px-3 text-[13px]"
                  placeholder={hasTrongridKey ? '已加密保存，留空则保持不变' : '粘贴 TronGrid API Key'}
                />
                <p className="text-[11.5px] mt-1" style={{ color: 'var(--ui-fg-muted)' }}>
                  选填，填入可提高 TRC20 链上查单频率上限
                </p>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[13px] font-medium" style={{ color: 'var(--ui-fg-secondary)' }}>
                    BSCScan API Key（选填）
                  </label>
                  {hasBscscanKey && (
                    <span className="inline-flex items-center gap-1 text-[11.5px]" style={{ color: 'var(--ui-success)' }}>
                      <Shield className="w-3 h-3" />
                      已保存
                    </span>
                  )}
                </div>
                <input
                  type="password"
                  value={usdt.bscscan_api_key}
                  onChange={(e) => setUsdt({ ...usdt, bscscan_api_key: e.target.value })}
                  className="ui-input ui-mono w-full h-[36px] px-3 text-[13px]"
                  placeholder={hasBscscanKey ? '已加密保存，留空则保持不变' : '粘贴 BSCScan API Key'}
                />
                <p className="text-[11.5px] mt-1" style={{ color: 'var(--ui-fg-muted)' }}>
                  启用 BEP20 时建议填写，免费申请
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Binance Pay Personal Read-Only API Form */}
        {activeProvider === 'binance_pay' && (
          <div className="space-y-4">
            <div
              className="flex items-center justify-between py-3 px-3.5 rounded-[12px]"
              style={{ backgroundColor: 'var(--ui-bg-subtle)' }}
            >
              <div>
                <div className="text-[13.5px] font-medium" style={{ color: 'var(--ui-fg)' }}>
                  启用通道
                </div>
                <div className="text-[12px]" style={{ color: 'var(--ui-fg-muted)' }}>
                  买家通过币安 App 站内转账 0 手续费秒到，自动识别发卡
                </div>
              </div>
              <ToggleSwitch
                checked={binancePay.enabled}
                onChange={(v) => setBinancePay({ ...binancePay, enabled: v })}
                label="启用币安站内转账"
              />
            </div>

            {renderBrandingFields(
              binancePay.display_name,
              (val) => setBinancePay({ ...binancePay, display_name: val }),
              binancePay.icon_url,
              () => setBinancePay((prev) => ({ ...prev, icon_url: '' })),
              binancePay.fee_rate_percent,
              (val) => setBinancePay({ ...binancePay, fee_rate_percent: val }),
              binancePay.fee_fixed_yuan,
              (val) => setBinancePay({ ...binancePay, fee_fixed_yuan: val }),
              binancePay.min_amount_yuan,
              (val) => setBinancePay({ ...binancePay, min_amount_yuan: val }),
              binancePay.max_amount_yuan,
              (val) => setBinancePay({ ...binancePay, max_amount_yuan: val }),
              '币安站内转账'
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                  人民币汇率（CNY / USDT）
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={binancePay.cny_rate}
                  onChange={(e) => setBinancePay({ ...binancePay, cny_rate: e.target.value })}
                  className="ui-input ui-mono w-full h-[36px] px-3 text-[13px]"
                  placeholder="7.25"
                />
              </div>
              <div>
                <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                  币安收款 UID
                </label>
                <input
                  type="text"
                  value={binancePay.binance_uid}
                  onChange={(e) => setBinancePay({ ...binancePay, binance_uid: e.target.value })}
                  className="ui-input ui-mono w-full h-[36px] px-3 text-[13px]"
                  placeholder="例如 123456789"
                />
              </div>
            </div>

            {/* Personal QR Image Upload */}
            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                个人收款码图片（选填）
              </label>
              <input
                ref={qrFileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={handleUploadQrImage}
                className="hidden"
              />
              <div className="flex flex-wrap items-center gap-3">
                {binancePay.qr_image ? (
                  <img
                    src={binancePay.qr_image}
                    alt="币安收款码预览"
                    className="w-16 h-16 rounded-[10px] object-cover shrink-0"
                    style={{
                      border: '1px solid var(--ui-border-strong)',
                      backgroundColor: 'var(--ui-bg-subtle)',
                    }}
                  />
                ) : (
                  <div
                    className="w-16 h-16 rounded-[10px] flex items-center justify-center shrink-0 text-[11px]"
                    style={{
                      border: '1px dashed var(--ui-border-strong)',
                      backgroundColor: 'var(--ui-bg-subtle)',
                      color: 'var(--ui-fg-muted)',
                    }}
                  >
                    未上传
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={uploadingQr}
                    onClick={() => qrFileInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-1.5 h-[36px] px-3.5 rounded-[10px] text-[13px] font-medium cursor-pointer transition-colors hover:bg-[var(--ui-surface-hover)] disabled:opacity-60"
                    style={{
                      border: '1px solid var(--ui-border-strong)',
                      backgroundColor: 'var(--ui-surface)',
                      color: 'var(--ui-fg)',
                    }}
                  >
                    <ImagePlus className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                    {uploadingQr ? '上传中...' : binancePay.qr_image ? '更换收款码' : '上传收款码'}
                  </button>
                  {binancePay.qr_image && (
                    <button
                      type="button"
                      onClick={() => setBinancePay((prev) => ({ ...prev, qr_image: '' }))}
                      className="inline-flex items-center justify-center gap-1.5 h-[36px] px-3 rounded-[10px] text-[13px] font-medium cursor-pointer transition-colors hover:bg-[var(--ui-surface-hover)]"
                      style={{
                        border: '1px solid var(--ui-border-strong)',
                        backgroundColor: 'var(--ui-surface)',
                        color: 'var(--ui-danger)',
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                      移除
                    </button>
                  )}
                </div>
              </div>
              <p className="text-[11.5px] mt-1.5" style={{ color: 'var(--ui-fg-muted)' }}>
                上传币安 App 个人收款码（JPG/PNG/WebP，≤ 5MB），将展示在收银台方便买家扫码。
              </p>
            </div>

            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ui-fg-secondary)' }}>
                API 网关地址
              </label>
              <input
                type="url"
                value={binancePay.api_base_url}
                onChange={(e) => setBinancePay({ ...binancePay, api_base_url: e.target.value })}
                className="ui-input ui-mono w-full h-[36px] px-3 text-[13px]"
                placeholder="https://api.binance.com"
              />
              <p className="text-[11.5px] mt-1" style={{ color: 'var(--ui-fg-muted)' }}>
                若服务器所在地区受限，可填写反代地址
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-[13px] font-medium" style={{ color: 'var(--ui-fg-secondary)' }}>
                  币安 API Key（仅只读）
                </label>
                {hasBinanceApiKey && (
                  <span className="inline-flex items-center gap-1 text-[12px]" style={{ color: 'var(--ui-success)' }}>
                    <Shield className="w-3 h-3" />
                    已加密保存
                  </span>
                )}
              </div>
              <input
                type="password"
                value={binancePay.api_key}
                onChange={(e) => setBinancePay({ ...binancePay, api_key: e.target.value })}
                className="ui-input ui-mono w-full h-[36px] px-3 text-[13px]"
                placeholder={
                  hasBinanceApiKey ? '已加密保存，留空则保持不变' : '粘贴币安只读 API Key'
                }
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-[13px] font-medium" style={{ color: 'var(--ui-fg-secondary)' }}>
                  币安 API Secret（仅只读）
                </label>
                {hasBinanceApiSecret && (
                  <span className="inline-flex items-center gap-1 text-[12px]" style={{ color: 'var(--ui-success)' }}>
                    <Shield className="w-3 h-3" />
                    已加密保存
                  </span>
                )}
              </div>
              <input
                type="password"
                value={binancePay.api_secret}
                onChange={(e) => setBinancePay({ ...binancePay, api_secret: e.target.value })}
                className="ui-input ui-mono w-full h-[36px] px-3 text-[13px]"
                placeholder={
                  hasBinanceApiSecret ? '已加密保存，留空则保持不变' : '粘贴币安只读 API Secret'
                }
              />
              <p className="text-[11.5px] mt-1.5" style={{ color: 'var(--ui-fg-muted)' }}>
                安全提示：在币安后台创建 API 时只需勾选「允许读取」，切勿开启现货交易或提现权限。
              </p>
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
                onChange={(v) => setMock({ ...mock, enabled: v })}
                label="启用模拟支付"
              />
            </div>

            {renderBrandingFields(
              mock.display_name,
              (val) => setMock({ ...mock, display_name: val }),
              mock.icon_url,
              () => setMock((prev) => ({ ...prev, icon_url: '' })),
              mock.fee_rate_percent,
              (val) => setMock({ ...mock, fee_rate_percent: val }),
              mock.fee_fixed_yuan,
              (val) => setMock({ ...mock, fee_fixed_yuan: val }),
              mock.min_amount_yuan,
              (val) => setMock({ ...mock, min_amount_yuan: val }),
              mock.max_amount_yuan,
              (val) => setMock({ ...mock, max_amount_yuan: val }),
              '测试模拟支付'
            )}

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

import React, { useState } from 'react';
import { Check, Copy, KeyRound } from 'lucide-react';
import { useToast } from '../../components/ui/Toast';

interface CardDeliveryBoxProps {
  cards: string[];
  orderNo?: string;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export const CardDeliveryBox: React.FC<CardDeliveryBoxProps> = ({ cards, orderNo }) => {
  const { showToast } = useToast();
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);

  const handleCopySingle = async (card: string, idx: number) => {
    const ok = await copyText(card);
    if (ok) {
      setCopiedIndex(idx);
      showToast('已复制该条卡密', 'success');
      window.setTimeout(() => setCopiedIndex((cur) => (cur === idx ? null : cur)), 1800);
    } else {
      showToast('复制失败，请手动选中复制', 'error');
    }
  };

  const handleCopyAll = async () => {
    const ok = await copyText(cards.join('\n'));
    if (ok) {
      setCopiedAll(true);
      showToast(`已复制全部 ${cards.length} 条卡密`, 'success');
      window.setTimeout(() => setCopiedAll(false), 1800);
    } else {
      showToast('复制失败，请手动选中复制', 'error');
    }
  };

  return (
    <div
      className="rounded-[18px] p-4 sm:p-5"
      style={{
        backgroundColor: 'var(--ui-sunken)',
        border: '1px solid var(--ui-border-strong)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3.5">
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 shrink-0" style={{ color: 'var(--ui-accent-fg)' }} />
          <span className="text-[14px] font-medium" style={{ color: 'var(--ui-fg)' }}>
            已发放卡密
          </span>
          <span
            className="text-[12px] px-2 py-0.5 rounded-full ui-tabular"
            style={{
              backgroundColor: 'var(--ui-accent-wash)',
              color: 'var(--ui-accent-fg)',
            }}
          >
            共 {cards.length} 条
          </span>
        </div>

        {cards.length > 1 && (
          <button
            type="button"
            onClick={handleCopyAll}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] text-[12.5px] font-medium transition-colors cursor-pointer"
            style={{
              backgroundColor: 'var(--ui-primary)',
              color: 'var(--ui-fg-on-primary)',
            }}
          >
            {copiedAll ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedAll ? '已全部复制' : '复制全部'}</span>
          </button>
        )}
      </div>

      <div className="space-y-2">
        {cards.map((card, idx) => (
          <div
            key={`${orderNo || 'card'}-${idx}`}
            className="flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-[12px]"
            style={{
              backgroundColor: 'var(--ui-surface)',
              border: '1px solid var(--ui-border)',
            }}
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <span
                className="text-[11.5px] ui-mono ui-tabular shrink-0 px-1.5 py-0.5 rounded-[6px]"
                style={{
                  backgroundColor: 'var(--ui-bg-subtle)',
                  color: 'var(--ui-fg-muted)',
                }}
              >
                {String(idx + 1).padStart(2, '0')}
              </span>
              <code
                className="ui-mono text-[13px] sm:text-[13.5px] break-all select-all"
                style={{ color: 'var(--ui-fg)' }}
              >
                {card}
              </code>
            </div>

            <button
              type="button"
              onClick={() => handleCopySingle(card, idx)}
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-[10px] text-[12px] font-medium shrink-0 transition-colors cursor-pointer"
              style={{
                backgroundColor: 'var(--ui-bg-subtle)',
                color: copiedIndex === idx ? 'var(--ui-success)' : 'var(--ui-fg-secondary)',
                border: '1px solid var(--ui-border)',
              }}
              aria-label={`复制第 ${idx + 1} 条卡密`}
            >
              {copiedIndex === idx ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>已复制</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>复制</span>
                </>
              )}
            </button>
          </div>
        ))}
      </div>

      <p className="mt-3 text-[12.5px] leading-relaxed" style={{ color: 'var(--ui-fg-muted)' }}>
        请妥善保存以上卡密。后续也可随时通过「订单查询」凭下单邮箱或订单号与查单密码再次查看。
      </p>
    </div>
  );
};

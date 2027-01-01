import React, { useState } from 'react';
import { BookOpen, Check, Copy, ExternalLink, KeyRound } from 'lucide-react';
import { copyToClipboard } from '../../lib/api';
import { useToast } from '../../components/ui/Toast';

interface CardDeliveryBoxProps {
  cards: string[];
  orderNo?: string;
  deliveryType?: 'auto' | 'manual';
  deliveryContent?: string;
  deliveryNote?: string;
  manualPaidNote?: string;
}

export const PostPaymentNoteCard: React.FC<{
  title?: string;
  content: string;
  className?: string;
}> = ({ title = '付款后说明', content, className = '' }) => {
  const { showToast } = useToast();
  const [copied, setCopied] = useState(false);
  const trimmed = content.trim();
  if (!trimmed) return null;

  const handleCopy = async () => {
    const ok = await copyToClipboard(trimmed);
    if (ok) {
      setCopied(true);
      showToast(`已复制${title}`, 'success');
      window.setTimeout(() => setCopied(false), 1800);
    } else {
      showToast('复制失败，请手动选中复制', 'error');
    }
  };

  return (
    <div
      className={`rounded-[14px] p-3.5 sm:p-4 text-left ${className}`}
      style={{
        backgroundColor: 'var(--ui-surface)',
        border: '1px solid var(--ui-border)',
        borderLeft: '3px solid var(--ui-accent)',
      }}
    >
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-1.5">
          <BookOpen className="w-4 h-4 shrink-0" style={{ color: 'var(--ui-accent-fg)' }} />
          <span className="text-[13.5px] font-medium" style={{ color: 'var(--ui-fg)' }}>
            {title}
          </span>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[8px] text-[12px] leading-none font-medium shrink-0 transition-colors cursor-pointer"
          style={{
            backgroundColor: 'var(--ui-bg-subtle)',
            color: copied ? 'var(--ui-success)' : 'var(--ui-fg-secondary)',
            border: '1px solid var(--ui-border)',
          }}
        >
          {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? '已复制' : '复制说明'}</span>
        </button>
      </div>
      <div
        className="text-[13.5px] leading-relaxed whitespace-pre-wrap break-words"
        style={{ color: 'var(--ui-fg-secondary)' }}
      >
        {renderNoteWithLinks(trimmed)}
      </div>
    </div>
  );
};

const URL_SPLIT_RE = /(https?:\/\/[^\s<>"'`\u3000-\u303F\uFF00-\uFFEF]+)/g;
const TRAILING_PUNCT_RE = /[),.;:!?]+$/;

function renderNoteWithLinks(text: string): React.ReactNode[] {
  const parts = text.split(URL_SPLIT_RE);
  return parts.map((part, idx) => {
    if (/^https?:\/\//i.test(part)) {
      const trailingMatch = part.match(TRAILING_PUNCT_RE);
      const trailing = trailingMatch ? trailingMatch[0] : '';
      const href = trailing ? part.slice(0, -trailing.length) : part;
      return (
        <React.Fragment key={idx}>
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-baseline gap-0.5 underline underline-offset-4 break-all font-medium transition-opacity hover:opacity-80"
            style={{ color: 'var(--ui-accent-fg)' }}
          >
            <span>{href}</span>
            <ExternalLink className="w-3 h-3 inline shrink-0 translate-y-[1px]" />
          </a>
          {trailing}
        </React.Fragment>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const CardDeliveryBox: React.FC<CardDeliveryBoxProps> = ({
  cards,
  orderNo,
  deliveryType = 'auto',
  deliveryContent,
  deliveryNote,
  manualPaidNote,
}) => {
  const { showToast } = useToast();
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);
  const [copiedContent, setCopiedContent] = useState(false);

  const trimmedContent = (deliveryContent || '').trim();
  const trimmedNote = (deliveryNote || '').trim();
  const trimmedManualPaidNote = (manualPaidNote || '').trim();

  const handleCopyContent = async () => {
    if (!trimmedContent) return;
    const ok = await copyToClipboard(trimmedContent);
    if (ok) {
      setCopiedContent(true);
      showToast('已复制发货内容', 'success');
      window.setTimeout(() => setCopiedContent(false), 1800);
    } else {
      showToast('复制失败，请手动选中复制', 'error');
    }
  };

  const handleCopySingle = async (card: string, idx: number) => {
    const ok = await copyToClipboard(card);
    if (ok) {
      setCopiedIndex(idx);
      showToast('已复制该条卡密', 'success');
      window.setTimeout(() => setCopiedIndex((cur) => (cur === idx ? null : cur)), 1800);
    } else {
      showToast('复制失败，请手动选中复制', 'error');
    }
  };

  const handleCopyAll = async () => {
    const ok = await copyToClipboard(cards.join('\n'));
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
      {cards.length > 0 && (
        <>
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
                  className="inline-flex items-center gap-1 h-8 px-2.5 rounded-[8px] text-[12px] font-medium shrink-0 transition-colors cursor-pointer"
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
        </>
      )}

      {trimmedContent && (
        <div
          className={`${cards.length > 0 ? 'mt-4' : ''} rounded-[14px] p-3.5 sm:p-4`}
          style={{
            backgroundColor: 'var(--ui-surface)',
            border: '1px solid var(--ui-border)',
          }}
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-1.5">
              <KeyRound className="w-4 h-4 shrink-0" style={{ color: 'var(--ui-accent-fg)' }} />
              <span className="text-[13.5px] font-medium" style={{ color: 'var(--ui-fg)' }}>
                发货内容
              </span>
            </div>
            <button
              type="button"
              onClick={handleCopyContent}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[8px] text-[12px] leading-none font-medium shrink-0 transition-colors cursor-pointer"
              style={{
                backgroundColor: 'var(--ui-bg-subtle)',
                color: copiedContent ? 'var(--ui-success)' : 'var(--ui-fg-secondary)',
                border: '1px solid var(--ui-border)',
              }}
            >
              {copiedContent ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              <span>{copiedContent ? '已复制' : '复制内容'}</span>
            </button>
          </div>
          <div
            className="text-[13.5px] leading-relaxed whitespace-pre-wrap break-words"
            style={{ color: 'var(--ui-fg)' }}
          >
            {renderNoteWithLinks(trimmedContent)}
          </div>
        </div>
      )}

      {cards.length === 0 && !trimmedContent && deliveryType === 'manual' && (
        <div
          className="rounded-[14px] p-3.5 sm:p-4 text-[13.5px] leading-relaxed"
          style={{
            backgroundColor: 'var(--ui-surface)',
            border: '1px solid var(--ui-border)',
            color: 'var(--ui-fg-secondary)',
          }}
        >
          商家已完成手动发货处理，请查收对应权益；如有疑问可随时联系客服。
        </div>
      )}

      {trimmedManualPaidNote && (
        <PostPaymentNoteCard
          title="付款后说明"
          content={trimmedManualPaidNote}
          className={cards.length > 0 || trimmedContent || deliveryType === 'manual' ? 'mt-4' : ''}
        />
      )}

      {trimmedNote && (
        <PostPaymentNoteCard
          title="使用说明"
          content={trimmedNote}
          className={
            cards.length > 0 || trimmedContent || trimmedManualPaidNote || deliveryType === 'manual'
              ? 'mt-4'
              : ''
          }
        />
      )}

      <p className="mt-3 text-[12.5px] leading-relaxed" style={{ color: 'var(--ui-fg-muted)' }}>
        请妥善保存以上卡密。后续也可随时通过「订单查询」凭下单邮箱或订单号与查单密码再次查看。
      </p>
    </div>
  );
};

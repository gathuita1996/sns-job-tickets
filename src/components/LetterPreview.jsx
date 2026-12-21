import { memo } from 'react'
import { PAGE } from '../lib/letterLayout'
import { LETTER_LOGO_PNG, LETTER_WATERMARK_PNG } from '../lib/letterImages'

// A warning letter as it will be sent, drawn on screen. It is drawn from the very same list of shapes and words that is written into the PDF
// (letterLayout.js), so what the Director checks here is what the member receives. layout: what fitLetter() gives.
const rgb = (c) => `rgb(${c.map((v) => Math.round(v * 255)).join(',')})`
const IMAGES = { logo: `data:image/png;base64,${LETTER_LOGO_PNG}`, watermark: `data:image/png;base64,${LETTER_WATERMARK_PNG}` }
const flip = (y) => PAGE.h - y            // the PDF page counts up from the bottom, the screen counts down from the top

function LetterPreview({ layout, label = 'Warning letter' }) {
  return (
    <svg viewBox={`0 0 ${PAGE.w} ${PAGE.h}`} role="img" aria-label={label} data-letter-preview="true" data-letter-size={layout.size}
      style={{ width: '100%', height: 'auto', display: 'block', background: '#fff', borderRadius: 4, border: '1px solid var(--line)', boxShadow: '0 6px 22px -12px rgba(20,40,60,0.35)' }}>
      <rect x="0" y="0" width={PAGE.w} height={PAGE.h} fill="#fff" />
      {layout.items.map((it, i) => {
        if (it.kind === 'rect') return <rect key={i} x={it.x} y={flip(it.y + it.h)} width={it.w} height={it.h} fill={rgb(it.fill)} />
        if (it.kind === 'line') return <line key={i} x1={it.x1} y1={flip(it.y1)} x2={it.x2} y2={flip(it.y2)} stroke={rgb(it.stroke)} strokeWidth={it.width} />
        if (it.kind === 'image') return <image key={i} href={IMAGES[it.id]} x={it.x} y={flip(it.y + it.h)} width={it.w} height={it.h} preserveAspectRatio="none" />
        if (it.kind === 'text') {
          // each piece of text is stretched or squeezed to exactly the width it has in the PDF, so the screen looks the same even in another font
          return <text key={i} x={it.x} y={flip(it.y)} fontSize={it.size} fontFamily="Helvetica, Arial, 'Liberation Sans', sans-serif" fontWeight={it.font === 'bold' ? 700 : 400}
            fontStyle={it.font === 'italic' ? 'italic' : 'normal'} fill={rgb(it.fill)} textLength={it.w} lengthAdjust="spacingAndGlyphs" xmlSpace="preserve">{it.text}</text>
        }
        return null
      })}
    </svg>
  )
}
export default memo(LetterPreview)

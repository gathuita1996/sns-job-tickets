import { bodyBlocks } from '../lib/communications'
import { longDate } from '../lib/warningLetter'

// A piece of news or an update as it is shown to people (Update 56): a headline, who it is from and when, and the message. It has no letterhead.
// Used by the window that opens it, and by the Director's and the admin's preview while they write it.
export function NewsBlock({ block }) {
  if (block.type === 'bullets') return <ul>{block.items.map((t, i) => <li key={i}>{t}</li>)}</ul>
  if (block.type === 'numbered') return <ol>{block.items.map((t, i) => <li key={i}>{t}</li>)}</ol>
  return <p>{block.lines.map((t, i) => <span key={i}>{t}<br /></span>)}</p>
}

// title, body (already tidy), from (a name), date ("YYYY-MM-DD"), preview: true while it is being written (empty parts show as {curly braces})
//   photo (Update 57)  the picture of the news, "data:image/jpeg;base64,..." (shown under the headline)
//   photoState         while the picture of news that was posted is being fetched: 'loading', or 'error' (with onRetryPhoto to try again)
export default function NewsCard({ title, body, from, date, preview = false, photo = '', photoState = '', onRetryPhoto }) {
  const blocks = bodyBlocks(body)
  return (
    <article className="sns-news-card" data-news-card="true" data-news-preview={preview ? 'true' : undefined}>
      <p className="sns-news-meta">News and update · {longDate(date)}{from ? ` · from ${from}` : ''}</p>
      <h4 className="sns-news-title">{title || (preview ? <span className="sns-text-soft">{'{Headline}'}</span> : '')}</h4>
      {photo ? (
        <figure className="sns-news-photo" data-news-photo="true"><img src={photo} alt={`Photo for the news: ${title || 'this post'}`} /></figure>
      ) : photoState === 'loading' ? (
        <div className="sns-news-photo sns-news-photo-wait" role="status" data-news-photo-loading="true">Loading the photo…</div>
      ) : photoState === 'error' ? (
        <div className="sns-news-photo sns-news-photo-wait" role="alert" data-news-photo-error="true">
          <span>The photo could not be loaded.</span>
          {onRetryPhoto && <button type="button" className="sns-btn-link" onClick={onRetryPhoto} data-news-photo-retry="true" style={{ marginLeft: '0.5rem' }}>Try again</button>}
        </div>
      ) : null}
      {blocks.length === 0 ? (preview ? <p className="sns-text-soft">{'{Message}'}</p> : null) : blocks.map((b, i) => <NewsBlock key={i} block={b} />)}
    </article>
  )
}

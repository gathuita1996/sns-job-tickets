// Update 57: a piece of news can have one optional photo, and news is previewed before it is posted.
// Plain logic and the shape of the screens and the database script only (no browser, no database): the photo rules in src/lib/newsPhoto.js, which are the same
// rules as the database function communication_photo_problem (compared word for word below), the way the photo travels with the news (communications.js), and the
// screens that carry it. (The same rules are also run against a real PostgreSQL by the maintainer's database tests; those are not part of the shipped app.)
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  PHOTO_ACCEPT, PHOTO_ATTEMPTS, PHOTO_MAX_BYTES, PHOTO_MAX_CHARS, PHOTO_MAX_INPUT, PHOTO_MAX_SIDE, PHOTO_PREFIX, PHOTO_TARGET_BYTES,
  fitSize, photoBytes, photoProblem, processPhoto, validatePhotoFile,
} from '../src/lib/newsPhoto.js'
import { COMM_NEEDS_UPDATE, PHOTO_NEEDS_UPDATE, communicationErrorMessage, issueParams, validateCommunication } from '../src/lib/communications.js'
import { mapCommunication } from '../src/lib/mappers.js'

let n = 0
const ok = async (name, fn) => { try { await fn(); n++ } catch (e) { console.error('FAIL', name, '\n', e && e.stack ? e.stack : e); process.exitCode = 1 } }
const read = (p) => readFileSync(fileURLToPath(new URL('../' + p, import.meta.url)), 'utf8')
const code = (text) => text.split('\n').filter((l) => !l.trim().startsWith('//') && !l.trim().startsWith('--')).join('\n')

// a pretend JPEG: it starts FF D8 FF, ends FF D9, and has the number of bytes asked for (the rules only look at the start, the end and the size)
const jpegBytes = (size) => { const b = Buffer.alloc(size, 0x41); b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; b[size - 2] = 0xff; b[size - 1] = 0xd9; return b }
const photoOf = (size) => PHOTO_PREFIX + jpegBytes(size).toString('base64')
const good = photoOf(2000)

// ======================================================================================================================
// 1. The picture's own rules
// ======================================================================================================================
await ok('the numbers: a photo is shrunk to 300 KB and 1280 pixels, and 400 KB is the most the database keeps', () => {
  assert.equal(PHOTO_MAX_INPUT, 15 * 1024 * 1024)
  assert.equal(PHOTO_MAX_SIDE, 1280)
  assert.equal(PHOTO_TARGET_BYTES, 300000)
  assert.equal(PHOTO_MAX_BYTES, 400000)
  assert.ok(PHOTO_TARGET_BYTES < PHOTO_MAX_BYTES, 'the app aims below the limit')
  assert.equal(PHOTO_PREFIX, 'data:image/jpeg;base64,')
  assert.equal(PHOTO_MAX_CHARS, 533336, 'four characters for every three bytes, rounded up')
  assert.equal(PHOTO_ACCEPT, 'image/jpeg,image/png,image/webp')
  assert.equal(PHOTO_ATTEMPTS.length, 7)
  assert.deepEqual(PHOTO_ATTEMPTS[0], [1, 0.85], 'the best quality first')
  for (let i = 1; i < PHOTO_ATTEMPTS.length; i++) assert.ok(PHOTO_ATTEMPTS[i][0] <= PHOTO_ATTEMPTS[i - 1][0] && PHOTO_ATTEMPTS[i][1] <= PHOTO_ATTEMPTS[i - 1][1] + 0.1, 'every try is smaller or poorer than the one before')
})

await ok('the file that was picked: a JPG, PNG or WebP of 15 MB at the most', () => {
  assert.equal(validatePhotoFile(null), 'Choose a photo.')
  assert.equal(validatePhotoFile(undefined), 'Choose a photo.')
  for (const type of ['image/jpeg', 'image/png', 'image/webp', 'IMAGE/JPEG']) assert.equal(validatePhotoFile({ type, size: 1000 }), null, type)
  for (const type of ['image/gif', 'image/svg+xml', 'application/pdf', 'text/plain', '', undefined]) assert.equal(validatePhotoFile({ type, size: 1000 }), 'Use a JPG, PNG or WebP photo.', String(type))
  assert.equal(validatePhotoFile({ type: 'image/jpeg', size: PHOTO_MAX_INPUT }), null, '15 MB exactly is fine')
  assert.equal(validatePhotoFile({ type: 'image/jpeg', size: PHOTO_MAX_INPUT + 1 }), 'That photo is too large. Choose one under 15 MB.')
})

await ok('the size: no side longer than 1280, the shape kept, never made bigger', () => {
  assert.deepEqual(fitSize(4000, 3000), { width: 1280, height: 960 })
  assert.deepEqual(fitSize(3000, 4000), { width: 960, height: 1280 })
  assert.deepEqual(fitSize(1280, 1280), { width: 1280, height: 1280 })
  assert.deepEqual(fitSize(800, 600), { width: 800, height: 600 }, 'a small photo stays as it is')
  assert.deepEqual(fitSize(1281, 1), { width: 1280, height: 1 }, 'a thin strip keeps at least one pixel')
  assert.deepEqual(fitSize(0, 0), { width: 1, height: 1})
  assert.deepEqual(fitSize('abc', undefined), { width: 1, height: 1 })
  assert.deepEqual(fitSize(4000, 3000, 640), { width: 640, height: 480 })
})

await ok('the bytes of a picture written as text', () => {
  assert.equal(photoBytes(photoOf(100)), 100)
  assert.equal(photoBytes(photoOf(101)), 101, 'one "=" of padding')
  assert.equal(photoBytes(photoOf(102)), 102, 'two "=" of padding')
  assert.equal(photoBytes(photoOf(400000)), 400000)
  for (const bad of [null, undefined, 5, '', 'data:image/png;base64,AAAA', PHOTO_PREFIX, PHOTO_PREFIX + 'AAA', PHOTO_PREFIX + 'AA*A', PHOTO_PREFIX + 'AAAA===']) assert.equal(photoBytes(bad), 0, String(bad))
})

await ok('a finished photo is kept only when it is a JPEG of no more than 400 KB, with the same sentences the database says', () => {
  assert.equal(photoProblem(good), '')
  assert.equal(photoProblem(photoOf(100)), '', '100 bytes is the least')
  assert.equal(photoProblem(photoOf(PHOTO_MAX_BYTES)), '', '400,000 bytes is the most')
  const notJpeg = 'The photo must be a JPEG picture.', large = 'The photo is too large (400 KB at most). Choose a smaller picture.', notKept = 'The photo is not a picture that can be kept. Choose it again.'
  for (const bad of [null, undefined, 5, '', 'hello', 'data:image/png;base64,' + jpegBytes(500).toString('base64'), 'DATA:IMAGE/JPEG;BASE64,AAAA']) assert.equal(photoProblem(bad), notJpeg, String(bad))
  assert.equal(photoProblem(photoOf(PHOTO_MAX_BYTES + 1)), large, 'one byte over')
  assert.equal(photoProblem(PHOTO_PREFIX + 'A'.repeat(PHOTO_MAX_CHARS + 4)), large, 'far too much text is too large before it is anything else')
  assert.equal(photoProblem(photoOf(99)), notKept, 'under 100 bytes is not a picture')
  assert.equal(photoProblem(PHOTO_PREFIX + 'AAAA'), notKept, 'too short')
  assert.equal(photoProblem(PHOTO_PREFIX + 'AAAAAAA'), notKept, 'not a whole number of groups of four')
  assert.equal(photoProblem(PHOTO_PREFIX + jpegBytes(500).toString('base64').replace(/^./, '*')), notKept, 'a character that is not base64')
  assert.equal(photoProblem(PHOTO_PREFIX + jpegBytes(500).toString('base64') + '=='), notKept, 'padding that does not fit')
  const png = Buffer.alloc(500, 0x41); png[0] = 0x89; png[1] = 0x50; png[2] = 0x4e
  assert.equal(photoProblem(PHOTO_PREFIX + png.toString('base64')), notKept, 'it says JPEG but the bytes are not (no FF D8 FF at the start)')
  const cut = jpegBytes(500); cut[498] = 0; cut[499] = 0
  assert.equal(photoProblem(PHOTO_PREFIX + cut.toString('base64')), notKept, 'a picture cut short has no FF D9 at the end')
  assert.equal(photoProblem(PHOTO_PREFIX + jpegBytes(500).toString('base64').replace(/\+/g, '-')), '', 'nothing odd in a normal one')
})

// ======================================================================================================================
// 2. Making the picture small: processPhoto
// ======================================================================================================================
const fakeOpen = (width, height, bytesFor, log = []) => async () => ({
  width, height,
  encode(w, h, q) { log.push([w, h, q]); const size = bytesFor(w, h, q); return size == null ? 'data:image/png;base64,AAAA' : photoOf(size) },
  close() { log.closed = (log.closed || 0) + 1 },
})

await ok('a big photo from a phone is shrunk until it is 300 KB or less, trying the best first, and the photo is closed afterwards', async () => {
  const log = []
  // pretend the picture is w * h * quality / 10 bytes: 1280x960 at 0.85 is about 104 KB: fine at once
  const url = await processPhoto({ type: 'image/jpeg', size: 6e6 }, { open: fakeOpen(4000, 3000, (w, h, q) => Math.round(w * h * q / 10), log) })
  assert.equal(log.length, 1)
  assert.deepEqual(log[0], [1280, 960, 0.85], 'the biggest size allowed, at the best quality')
  assert.equal(photoProblem(url), ''); assert.ok(photoBytes(url) <= PHOTO_TARGET_BYTES)
  assert.equal(log.closed, 1)
  // a picture that is too heavy at first: lower quality, then smaller
  const heavy = []
  const second = await processPhoto({ type: 'image/png', size: 9e6 }, { open: fakeOpen(4000, 3000, (w, h, q) => Math.round(w * h * q / 2.5), heavy) })
  assert.ok(heavy.length > 1 && heavy.length <= PHOTO_ATTEMPTS.length, `${heavy.length} tries`)
  assert.deepEqual(heavy.slice(0, 3).map((t) => t[2]), [0.85, 0.75, 0.65], 'quality comes down first')
  assert.ok(heavy.every((t, i) => i === 0 || t[0] <= heavy[i - 1][0]), 'then the size comes down')
  assert.ok(photoBytes(second) <= PHOTO_TARGET_BYTES, 'and it stops at the first one that is small enough')
  assert.equal(heavy.closed, 1)
  // a small photo is not made bigger
  const tiny = []
  await processPhoto({ type: 'image/webp', size: 1000 }, { open: fakeOpen(300, 200, () => 5000, tiny) })
  assert.deepEqual(tiny[0], [300, 200, 0.85])
})

await ok('a photo that cannot be made small enough, cannot be opened, is the wrong kind, or comes out as something else is refused in plain words', async () => {
  const log = []
  await assert.rejects(processPhoto({ type: 'image/jpeg', size: 1e6 }, { open: fakeOpen(4000, 3000, () => 900000, log) }), /That photo could not be made small enough\. Try another one\./)
  assert.equal(log.length, PHOTO_ATTEMPTS.length, 'every try was made')
  assert.equal(log.closed, 1, 'and the photo was closed')
  await assert.rejects(processPhoto({ type: 'image/jpeg', size: 1e6 }, { open: async () => { throw new Error('bad data') } }), /That photo could not be opened\. Try another one\./)
  let opened = 0
  await assert.rejects(processPhoto({ type: 'image/gif', size: 1e6 }, { open: async () => { opened++; return {} } }), /Use a JPG, PNG or WebP photo\./)
  await assert.rejects(processPhoto({ type: 'image/jpeg', size: PHOTO_MAX_INPUT + 1 }, { open: async () => { opened++; return {} } }), /too large/)
  await assert.rejects(processPhoto(null, { open: async () => { opened++; return {} } }), /Choose a photo\./)
  assert.equal(opened, 0, 'a wrong file is refused before it is opened')
  // a browser that cannot make a JPEG hands back a PNG: that is never kept
  await assert.rejects(processPhoto({ type: 'image/jpeg', size: 1e6 }, { open: fakeOpen(800, 600, () => null) }), /could not be made small enough/)
  // one try that fails does not stop the next
  let first = true
  const url = await processPhoto({ type: 'image/jpeg', size: 1e6 }, { open: async () => ({ width: 800, height: 600, encode() { if (first) { first = false; throw new Error('out of memory') } return photoOf(5000) }, close() {} }) })
  assert.equal(photoProblem(url), '')
})

// ======================================================================================================================
// 3. The database says the same
// ======================================================================================================================
const mig = read('supabase/update-57-migration.sql')
const sql = code(mig)
const fn = (text, from, to) => { const a = text.indexOf(from); assert.ok(a >= 0, `missing: ${from}`); const b = text.indexOf(to, a + from.length); return text.slice(a, b < 0 ? text.length : b) }

await ok('the database function checks the same things with the same words, number for number', () => {
  const body = fn(mig, 'create or replace function public.communication_photo_problem', 'end $$;')
  assert.ok(body.includes(`prefix    constant text := '${PHOTO_PREFIX}';`))
  assert.ok(body.includes(`max_bytes constant int  := ${PHOTO_MAX_BYTES};`))
  assert.ok(body.includes('max_chars constant int  := ((400000 + 2) / 3) * 4;'))
  assert.equal(Math.floor((400000 + 2) / 3) * 4, PHOTO_MAX_CHARS, 'the same count of characters (SQL divides whole numbers)')
  for (const s of ['The photo must be a JPEG picture.', 'The photo is too large (400 KB at most). Choose a smaller picture.', 'The photo is not a picture that can be kept. Choose it again.']) {
    assert.ok(body.includes(`'${s}'`), `the database says: ${s}`)
    assert.ok(read('src/lib/newsPhoto.js').includes(s.replace(/\(400 KB at most\)/, '(${Math.round(PHOTO_MAX_BYTES / 1000)} KB at most)')), `and so does the app: ${s}`)
  }
  assert.ok(body.includes("b64 !~ '^[A-Za-z0-9+/]+={0,2}$'") && read('src/lib/newsPhoto.js').includes('const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/'), 'the same text rule')
  assert.ok(body.includes('char_length(b64) < 8 or char_length(b64) % 4 <> 0'))
  assert.ok(body.includes('n < 100 or get_byte(raw, 0) <> 255 or get_byte(raw, 1) <> 216 or get_byte(raw, 2) <> 255 or get_byte(raw, n - 2) <> 255 or get_byte(raw, n - 1) <> 217'), 'FF D8 FF ... FF D9, at least 100 bytes')
  assert.ok(read('src/lib/newsPhoto.js').includes('n < 100 || head[0] !== 0xff || head[1] !== 0xd8 || head[2] !== 0xff || tail[tail.length - 2] !== 0xff || tail[tail.length - 1] !== 0xd9'))
  assert.match(body, /language plpgsql immutable/)
})

await ok('the photo is kept in its own table, readable by whoever can read the paper, written by nobody but issue_communication, and never changed afterwards', () => {
  assert.match(sql, /alter table public\.communications add column if not exists has_photo boolean not null default false;/)
  assert.match(sql, /create table if not exists public\.communication_photos \(\s*communication_id bigint primary key references public\.communications\(id\) on delete cascade,\s*photo\s+text not null,\s*constraint communication_photos_valid check \(public\.communication_photo_problem\(photo\) = ''\)\s*\);/)
  assert.match(sql, /alter table public\.communication_photos enable row level security;/)
  assert.match(sql, /revoke all on public\.communication_photos from anon, authenticated;\s*grant select on public\.communication_photos to authenticated;\s*grant select on public\.communication_photos to service_role;/)
  assert.ok(!/grant (insert|update|delete|all)[^;]*communication_photos/i.test(sql), 'no one is granted a write')
  assert.match(sql, /create policy "comm_photos_select" on public\.communication_photos for select\s+using \(exists \(select 1 from public\.communications c where c\.id = communication_photos\.communication_id\)\);/)
  assert.ok(!/create policy[^;]*on public\.communication_photos for (insert|update|delete|all)/i.test(sql), 'and no rule that lets anyone write')
  const locked = fn(mig, 'create or replace function public.communication_photo_locked', 'end $$;')
  assert.match(locked, /if auth\.uid\(\) is null then/)
  assert.match(locked, /raise exception 'A photo that has been posted cannot be changed or removed\.';/)
  assert.match(sql, /create trigger trg_communication_photo_locked before update or delete on public\.communication_photos\s+for each row execute function public\.communication_photo_locked\(\);/)
})

await ok('issue_communication takes the photo as a ninth value, only for news, checks it again, and writes the paper and its photo together; the old eight-value function is dropped', () => {
  assert.match(sql, /drop function if exists public\.issue_communication\(text, text, text, text, text, uuid\[\], text, text\);/)
  assert.match(sql, /create or replace function public\.issue_communication\(p_kind text, p_title text, p_body text, p_audience text, p_department text, p_members uuid\[\],\s+p_sign_name text, p_sign_title text, p_photo text default null\)/)
  const issue = fn(mig, 'create or replace function public.issue_communication', 'end $$;')
  assert.match(issue, /p_photo := nullif\(p_photo, ''\);/)
  assert.match(issue, /if p_kind <> 'news' then raise exception 'Only news and updates can have a photo\.'; end if;/)
  assert.match(issue, /photo_why := public\.communication_photo_problem\(p_photo\);\s+if photo_why <> '' then raise exception '%', photo_why; end if;/)
  assert.match(issue, /recipient_count, has_photo\)/)
  assert.match(issue, /me, left\(mp\.full_name, 80\), now\(\), array_length\(ids, 1\), p_photo is not null\)/)
  assert.match(issue, /insert into public\.communication_photos \(communication_id, photo\) values \(made\.id, p_photo\);/)
  assert.match(sql, /revoke all on function public\.issue_communication\(text, text, text, text, text, uuid\[\], text, text, text\) from public, anon;\s*grant execute on function public\.issue_communication\(text, text, text, text, text, uuid\[\], text, text, text\) to authenticated;/)
  assert.match(sql, /revoke all on function public\.communication_photo_problem\(text\) from public, anon, authenticated;\s*grant execute on function public\.communication_photo_problem\(text\) to service_role;/)
  // the paper itself can never have its flag changed: the lock that already compares every column of a paper (update 56) covers the new one
  assert.ok(/communication_locked/.test(read('supabase/update-56-migration.sql')))
})

// ======================================================================================================================
// 4. The photo travels with the news
// ======================================================================================================================
const newsForm = (o = {}) => ({ kind: 'news', title: 'Fibre line to Ukunda is live', body: 'The new line is switched on.', audience: 'all', department: '', members: [], signName: '', signTitle: '', ...o })

await ok('news can carry one photo, nobody else can, and a photo that is not allowed is named on the form', () => {
  let v = validateCommunication(newsForm({ photo: good }))
  assert.deepEqual(v.errors, {}); assert.equal(v.clean.photo, good)
  v = validateCommunication(newsForm())
  assert.deepEqual(v.errors, {}); assert.equal(v.clean.photo, null, 'the photo is optional')
  v = validateCommunication(newsForm({ photo: '' }))
  assert.deepEqual(v.errors, {}); assert.equal(v.clean.photo, null)
  v = validateCommunication(newsForm({ photo: 'data:image/png;base64,AAAA' }))
  assert.equal(v.errors.photo, 'The photo must be a JPEG picture.'); assert.equal(v.clean.photo, null)
  v = validateCommunication(newsForm({ photo: photoOf(PHOTO_MAX_BYTES + 1) }))
  assert.match(v.errors.photo, /too large/)
  // the other kinds never carry one, even if one is handed in
  const memo = validateCommunication({ ...newsForm({ photo: good }), kind: 'memo', signName: 'Florian Musau', signTitle: 'Managing Director' })
  assert.equal(memo.clean.photo, null); assert.ok(!('photo' in memo.errors))
})

await ok('only news with a photo sends p_photo, so a database without update 57 still takes everything else', () => {
  const withPhoto = issueParams(validateCommunication(newsForm({ photo: good })).clean)
  assert.equal(withPhoto.p_photo, good)
  assert.equal(withPhoto.p_kind, 'news')
  const without = issueParams(validateCommunication(newsForm()).clean)
  assert.ok(!('p_photo' in without), 'no photo, no p_photo: exactly what update 56 sent')
  assert.deepEqual(Object.keys(without), ['p_kind', 'p_title', 'p_body', 'p_audience', 'p_department', 'p_members', 'p_sign_name', 'p_sign_title'])
  const memo = issueParams({ ...validateCommunication({ ...newsForm({ photo: good }), kind: 'memo', signName: 'F M', signTitle: 'MD' }).clean, photo: good })
  assert.ok(!('p_photo' in memo), 'a memo never sends one')
})

await ok('what the person is told: the update to run when the database has no photos yet, and the database\'s own words about a photo', () => {
  assert.match(PHOTO_NEEDS_UPDATE, /update-57-migration\.sql/); assert.match(PHOTO_NEEDS_UPDATE, /without the photo/)
  assert.match(COMM_NEEDS_UPDATE, /update-56-migration\.sql/)
  const missing = { code: 'PGRST202', message: 'Could not find the function public.issue_communication(p_photo) in the schema cache' }
  assert.equal(communicationErrorMessage(missing, 'x', { photo: true }), PHOTO_NEEDS_UPDATE)
  assert.equal(communicationErrorMessage(missing, 'x'), COMM_NEEDS_UPDATE, 'for news without a photo it is the older update that is missing')
  assert.equal(communicationErrorMessage(missing, 'x', { photo: false }), COMM_NEEDS_UPDATE)
  for (const words of ['The photo must be a JPEG picture.', 'The photo is too large (400 KB at most). Choose a smaller picture.', 'The photo is not a picture that can be kept. Choose it again.', 'Only news and updates can have a photo.']) {
    assert.equal(communicationErrorMessage({ message: words }, 'fallback', { photo: true }), words, words)
  }
  assert.equal(communicationErrorMessage({ message: 'something odd' }, 'fallback', { photo: true }), 'fallback')
  assert.equal(communicationErrorMessage(null, 'fallback'), '')
})

await ok('a paper is known to have a photo only when the database says so', () => {
  const row = { id: 7, kind: 'news', title: 'T', body: 'B', audience: 'all', issued_by: 'u1', issued_by_name: 'A B', issued_at: '2026-12-22T10:00:00Z', letter_date: '2026-12-22', recipient_count: 3 }
  assert.equal(mapCommunication({ ...row, has_photo: true }).hasPhoto, true)
  for (const v of [false, null, undefined, 'true', 1]) assert.equal(mapCommunication({ ...row, has_photo: v }).hasPhoto, false, String(v))
  assert.equal(mapCommunication(row).hasPhoto, false, 'a database without update 57 has no such column: no photo')
})

// ======================================================================================================================
// 5. The screens
// ======================================================================================================================
await ok('the form: a photo step for news only, a preview before posting, and the official kinds still ask before they are sent', () => {
  const form = code(read('src/components/CommunicationForm.jsx'))
  assert.match(form, /import \{ PHOTO_ACCEPT, photoBytes, processPhoto \} from '\.\.\/lib\/newsPhoto'/)
  assert.match(form, /\{isNews && \(\s*<Step n=\{kinds\.length > 1 \? 4 : 3\} title="Photo \(optional\)"[^\n]*\n\s*<div className="sns-cm-photo" data-cm-photo-step="true">/, 'the photo step is shown for news only, and is optional')
  assert.match(form, /<input ref=\{photoInput\} type="file" accept=\{PHOTO_ACCEPT\} onChange=\{pickPhoto\}[^>]*data-cm-photo-input="true"/)
  for (const hook of ['data-cm-photo-choose', 'data-cm-photo-remove', 'data-cm-photo-thumb', 'data-cm-photo-ready', 'data-cm-photo-none', 'data-cm-photo-error']) assert.ok(form.includes(hook), hook)
  assert.match(form, /try \{ setPhoto\(await processPhoto\(file\)\) \} catch \(err\)/, 'a picked photo is shrunk first')
  assert.match(form, /e\.target\.value = ''/, 'the same photo can be chosen again')
  // the photo is part of what is checked and of what is sent
  assert.match(form, /const form = \{ kind, title, body, audience, department, members, signName, signTitle, photo \}/)
  // news goes to the preview; everything else to the question
  assert.match(form, /if \(kind === 'news'\) \{ setPreviewing\(true\); return \}\s+setConfirming\(true\)/)
  assert.ok(form.indexOf("if (photoBusy) { setProblem('The photo is still being prepared.") < form.indexOf("if (kind === 'news') { setPreviewing(true); return }"), 'a photo still being prepared stops the preview')
  assert.match(form, /data-cm-preview-screen="true"/); assert.match(form, /data-cm-preview-intro="true"/); assert.match(form, /data-cm-preview-audience="true"/)
  assert.match(form, /<NewsCard title=\{validation\.clean\.title\} body=\{validation\.clean\.body\} from=\{user\.fullName\} date=\{today\} photo=\{validation\.clean\.photo \|\| ''\} \/>/, 'the preview is the news card, as people will see it')
  assert.match(form, /onClick=\{send\} disabled=\{busy\} data-cm-post="true"/)
  assert.match(form, /onClick=\{backToForm\} disabled=\{busy\} data-cm-back-to-edit="true"/)
  assert.match(form, /\{isNews \? 'Preview post' : 'Send'\}|isNews \? <Eye size=\{16\} aria-hidden="true" \/> : <Send size=\{16\} aria-hidden="true" \/>\} \{isNews \? 'Preview post'/, 'the news button says Preview post')
  assert.match(form, /setPhoto\(''\); setPhotoError\(''\); setConfirming\(false\); setPreviewing\(false\)/, 'removing the photo goes back to the form')
  assert.match(form, /previewing \? 'Preview of the post'/)
  assert.match(form, /The \{kindName\.toLowerCase\(\)\} was \{isNews \? 'posted' : 'sent'\} to/)
  // leaving with a photo chosen asks first
  assert.match(form, /const dirty = !done && /); assert.ok(/photo/.test(form.slice(form.indexOf('const dirty = !done'), form.indexOf('const dirty = !done') + 400)), 'a chosen photo counts as something to lose')
})

await ok('the news card shows the photo, and says so while it is coming or when it could not be read', () => {
  const card = code(read('src/components/NewsCard.jsx'))
  assert.match(card, /data-news-photo/); assert.match(card, /className="sns-news-photo"/)
  assert.match(card, /<img src=\{photo\} alt=\{`Photo for the news: /)
  assert.match(card, /photoState === 'loading'/); assert.match(card, /photoState === 'error'/); assert.match(card, /onRetryPhoto/)
})

await ok('opening a piece of news with a photo reads the photo when it is opened; the list only shows a mark', () => {
  const ui = code(read('src/components/Communications.jsx'))
  assert.match(ui, /data-comm-photo-badge/)
  assert.match(ui, /hasPhoto/)
  assert.match(ui, /onLoadPhoto=\{actions\.onLoadPhoto\}/)
  assert.equal((ui.match(/onLoadPhoto=\{actions\.onLoadPhoto\}/g) || []).length, 3, 'every way of opening a paper can show the photo')
  const app = code(read('src/App.jsx'))
  assert.match(app, /from\('communication_photos'\)\.select\('photo'\)\.eq\('communication_id', communication\.id\)\.maybeSingle\(\)/)
  assert.match(app, /onLoadPhoto: handleLoadCommunicationPhoto/)
  assert.match(app, /communicationErrorMessage\(error, '[^']*', \{ photo: Boolean\(clean\.photo\) \}\)|\{ photo: Boolean\(clean\.photo\) \}/)
  assert.ok(!/select\('\*'\)[^\n]*communication_photos/.test(app), 'the photos are never read with the list')
  assert.ok(!/communication_photos/.test(code(read('src/lib/dataCore.js'))), 'and the backup does not carry them (they stay in the database)')
})

await ok('the looks: a photo fits any screen and keeps its shape; the preview scrolls and keeps its buttons in view', () => {
  const css = read('src/styles/index.css')
  assert.match(css, /\.sns-news-photo \{/); assert.match(css, /\.sns-news-photo img \{[^}]*width: 100%[^}]*object-fit: contain/, 'the whole photo is shown, whatever its shape')
  assert.match(css, /\.sns-cm-photo-thumb img \{[^}]*max-width: 100%/)
  assert.match(css, /\.sns-cm-previewscreen \{/); assert.match(css, /\.sns-cm-previewscroll \{[^}]*overflow-y: auto/)
  assert.ok(!/--ink-faint/.test(css.split('\n').filter((l) => /^\s*\.sns-(cm-photo|cm-preview|news-photo)/.test(l)).join('\n')), 'no faint ink on words')
})

await ok('the test chain runs this file, and the guide for the update is in the README', () => {
  const pkg = JSON.parse(read('package.json'))
  assert.match(pkg.scripts.test, /node scripts\/test-news-photo\.mjs/)
  const readme = read('README.md')
  assert.match(readme, /## Update 57/)
  assert.match(readme, /supabase\/update-57-migration\.sql/)
  assert.match(readme, /Preview post/)
})

console.log(`${n} news photo checks passed`)

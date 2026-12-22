import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { FormField } from './shared'
import { fetchJobTitles } from '../lib/jobTitlesApi'
import { JOB_TITLE_OTHER, sameTitle, titleChoices, titleSelection } from '../lib/jobTitles'

// Job titles (Update 57): the one shared list, and the one box every form uses to choose from it.
//
//   JobTitlesProvider  wraps the app (src/main.jsx): reads the list from the database (job_title_choices) when the page opens and again whenever
//                      reload() is called (after a profile is saved, and when the sign-up page opens), so a title somebody added with "Other"
//                      is offered to the next person. Until it has been read the four standard titles are offered.
//   useJobTitles()     { titles, reload }
//   JobTitleField      a drop-down of the titles, with "Other" at the end that opens a box to type a title that is not on the list. The words
//                      typed are not checked here: the form that uses the field asks titleProblem() (src/lib/jobTitles.js) when it is saved.

const JobTitlesContext = createContext({ titles: titleChoices([]), reload: async () => ({ ok: false }) })
export const useJobTitles = () => useContext(JobTitlesContext)

const sameList = (a, b) => a.length === b.length && a.every((t, i) => t === b[i])

export function JobTitlesProvider({ client, children }) {
  const [titles, setTitles] = useState(() => titleChoices([]))
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const reload = useCallback(async () => {
    const next = await fetchJobTitles(client)
    if (alive.current && next.ok) setTitles((old) => (sameList(old, next.titles) ? old : next.titles))
    return next
  }, [client])
  useEffect(() => { reload() }, [reload])
  const value = useMemo(() => ({ titles, reload }), [titles, reload])
  return <JobTitlesContext.Provider value={value}>{children}</JobTitlesContext.Provider>
}

// id      : the id of the drop-down (the box for Other gets `${id}-other`)
// value   : the title as the form holds it (the words typed, or the listed title)
// onChange: called with the new title ('' while nothing is chosen, or after Other is chosen and nothing is typed yet)
// extra   : titles this one person may hold that are not offered to everybody (the Director's own title)
// titles  : the list to offer instead of the shared one (tests, or a form that has its own)
export default function JobTitleField({ id = 'job-title', value, onChange, error, label = 'Job title', hint, extra, titles }) {
  const shared = useJobTitles()
  const list = useMemo(() => {
    const out = [...(titles || shared.titles)]
    for (const t of extra || []) if (!out.some((o) => sameTitle(o, t))) out.push(t)
    return out
  }, [titles, shared.titles, extra])
  // Until the person has used the box, what it shows follows the title the form holds (the sign-up form puts the department's title there).
  // After that the person's own choice of Other stays, whatever they type.
  const [touched, setTouched] = useState(false)
  const [chosenOther, setChosenOther] = useState(false)
  const derived = titleSelection(value, list)
  const showsOther = touched ? chosenOther : derived.choice === JOB_TITLE_OTHER
  const selected = showsOther ? JOB_TITLE_OTHER : derived.choice

  function pick(choice) {
    setTouched(true)
    if (choice === JOB_TITLE_OTHER) { setChosenOther(true); onChange('') }
    else { setChosenOther(false); onChange(choice) }
  }

  return (
    <FormField label={label} error={error} hint={hint} htmlFor={id}>
      <select id={id} className={`sns-input${selected === '' ? ' sns-select-placeholder' : ''}`} value={selected} onChange={(e) => pick(e.target.value)}
        aria-invalid={error ? 'true' : undefined} data-job-title-select="true">
        <option value="" disabled>Choose your job title</option>
        {list.map((t) => <option key={t} value={t}>{t}</option>)}
        <option value={JOB_TITLE_OTHER}>Other (type your job title)</option>
      </select>
      {showsOther && (
        <input id={`${id}-other`} className="sns-input" style={{ marginTop: '0.5rem' }} value={value || ''} placeholder="Type your job title" autoComplete="off"
          aria-label={`${label} (Other)`} aria-invalid={error ? 'true' : undefined} data-job-title-other="true" onChange={(e) => { setTouched(true); setChosenOther(true); onChange(e.target.value) }} />
      )}
    </FormField>
  )
}

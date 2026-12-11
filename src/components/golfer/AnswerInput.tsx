'use client';
// Event questions' answer types (Cam 2026-12-02: Short answer / Yes or no / A number / Pick one). One input for a
// course's question on the sign-up page and the organizer's page. The server checks every answer again
// (lib/event-signup cleanAnswer); a question without a type is a short answer, as before.
export type AnswerQuestion = { id: string; label: string; required: boolean; type?: 'text' | 'yesno' | 'number' | 'choice'; options?: string[] };

export function AnswerInput({ q, value, onChange, className, required = q.required }: {
  q: AnswerQuestion; value: string; onChange: (v: string) => void; className: string; required?: boolean;
}) {
  if (q.type === 'yesno' || (q.type === 'choice' && q.options?.length)) {
    const opts = q.type === 'yesno' ? ['Yes', 'No'] : q.options!;
    return (
      <select required={required} className={className} value={value} onChange={e => onChange(e.target.value)}>
        <option value="">{required ? 'Choose' : 'No answer'}</option>
        {opts.map(o => <option key={o} value={o}>{o}</option>)}
      </select>
    );
  }
  if (q.type === 'number') {
    return <input inputMode="decimal" required={required} maxLength={14} autoComplete="off" className={className} value={value} onChange={e => onChange(e.target.value)} />;
  }
  return <input required={required} maxLength={300} autoComplete="off" className={className} value={value} onChange={e => onChange(e.target.value)} />;
}

/** Explicit opt-in for WhatsApp updates (unticked by default: pre-ticked boxes aren't valid consent). */
export function WhatsAppOptIn({ id, checked, onChange, isDark = false }: { id: string; checked: boolean; onChange: (v: boolean) => void; isDark?: boolean }) {
  return (
    <label htmlFor={id} className={`terms-check${isDark ? " dark" : ""}`}>
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>Send me my invoice and project updates on WhatsApp. Reply STOP anytime.</span>
    </label>
  );
}

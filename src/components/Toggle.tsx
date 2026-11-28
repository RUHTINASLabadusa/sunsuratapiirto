interface Props {
  checked: boolean;
  onChange: () => void;
  label: string;
  className?: string;
}

/** Kytkin, joka näyttää mallin mukaiselta mutta on saavutettava switch-painike. */
export function Toggle({ checked, onChange, label, className }: Props) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={`toggle ${checked ? 'is-on' : ''} ${className ?? ''}`}
      onClick={onChange}
    >
      <span className="toggle-track"><span className="toggle-thumb" /></span>
      {label}
    </button>
  );
}

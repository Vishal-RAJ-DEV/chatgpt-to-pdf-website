import s from "./studio.module.css";

export function Mark() {
  return (
    <svg viewBox="0 0 156 116" aria-hidden="true" className={s.mark}>
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth="6"
        strokeLinejoin="round"
      >
        <path d="M64 35V16q0-10 10-10h37l30 30v62q0 10-10 10H74q-10 0-10-10v-8M111 6v30h30" />
        <path d="M72 57h22q12 0 12 12v29L90 87H57q-12 0-12-12v-6" />
        <path d="M9 79V43q0-11 12-11h40q12 0 12 11v13q0 11-12 11H26Z" />
      </g>
      <path
        stroke="var(--acid)"
        strokeWidth="5"
        d="M142 1v25m-11-19 22 13m-22 0 22-13"
      />
    </svg>
  );
}

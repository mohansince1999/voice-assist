import { useId } from 'react'

/** Original "My Local AI" mark: an M-shaped signal over a dot, in a rounded tile. */
export function LogoMark({ size = 28 }: { size?: number }) {
  const gid = useId()
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#14b8a6" />
          <stop offset="1" stopColor="#6366f1" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill={`url(#${gid})`} />
      <path d="M9 21V11l7 6 7-6v10" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="16" cy="24" r="1.6" fill="#fff" />
    </svg>
  )
}

export function Wordmark() {
  return (
    <div className="flex items-center gap-2 select-none">
      <LogoMark />
      <span className="text-[15px] font-semibold tracking-tight">
        My Local <span className="bg-gradient-to-r from-teal-500 to-indigo-500 bg-clip-text text-transparent">AI</span>
      </span>
    </div>
  )
}

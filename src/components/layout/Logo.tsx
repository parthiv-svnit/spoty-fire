export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <span className="logo-mark" style={{ width: size, height: size }} aria-hidden="true">
      <svg width={size * 0.56} height={size * 0.56} viewBox="0 0 24 24" fill="none">
        <path
          d="M12.6 2.2c.4 2.6-.6 4.4-2 6-1.5 1.6-3.1 3.2-3.1 6.1A5.5 5.5 0 0 0 13 19.8c3 0 5.5-2.4 5.5-5.6 0-2.6-1.4-4.3-2.6-5.7-.2 1.4-.9 2.5-2 3 .5-3.3-.3-6.6-1.3-9.3Z"
          fill="#fff"
        />
        <path d="M11 13.6v4.6a1.7 1.7 0 1 1-1.1-1.6v-4.5l4.3-1v1.6L11 13.6Z" fill="rgba(255,90,54,0.95)" />
      </svg>
    </span>
  );
}

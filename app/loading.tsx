export default function Loading() {
  return (
    <div
      data-glenn-loading="true"
      className="fixed inset-0 z-40 bg-white flex items-center justify-center"
    >
      <img
        src="/glenn-logo.svg"
        alt="Glenn Esports"
        className="h-9 w-auto object-contain animate-pulse"
      />
    </div>
  );
}

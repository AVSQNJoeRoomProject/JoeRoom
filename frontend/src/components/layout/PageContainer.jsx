export default function PageContainer({ children }) {
  return (
    <div className="h-dvh overflow-y-auto bg-slate-100">
      <div className="mx-auto flex min-h-full max-w-screen-2xl flex-col px-4 py-4 sm:px-6 sm:py-6 lg:px-10">
        {children}
      </div>
    </div>
  );
}

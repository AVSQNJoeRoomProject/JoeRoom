export default function PageContainer({ children }) {
  return (
    <div className="min-h-screen bg-slate-100">
      <div className="mx-auto flex min-h-screen max-w-screen-2xl flex-col px-6 py-6 lg:px-10">
        {children}
      </div>
    </div>
  );
}

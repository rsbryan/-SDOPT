export default function Loading() {
  return (
    <main className="grid min-h-screen place-items-center p-6">
      <div role="status" className="text-center">
        <p className="display text-2xl">SDOPT</p>
        <p className="mt-2 text-sm text-mist">Reading radar, buoys, the river gauge and county status…</p>
      </div>
    </main>
  );
}

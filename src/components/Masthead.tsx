import RefreshConditions from "@/components/RefreshConditions";

export default function Masthead({ fetchedAt }: { fetchedAt: string }) {
  return (
    <header className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="display text-xl leading-none tracking-[0.02em]">SDOPT</div>
        <div className="mt-1 truncate text-xs text-fog">South Bay plume tracker</div>
      </div>
      <RefreshConditions fetchedAt={fetchedAt} />
    </header>
  );
}

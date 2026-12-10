import { Cpu, HardDrive, Layers, MemoryStick, Zap } from "lucide-react";

const PRIORITIES = [
  { id: "normal", label: "Standard Queue", desc: "Balanced power allocation" },
  { id: "high", label: "High Priority", desc: "Low-latency training burst" },
  { id: "low", label: "Eco / Off-Peak", desc: "Energy-efficient scheduling" },
];

export default function ComputeClusterSelector({
  details = {},
  gpuCount,
  setGpuCount,
  vramGb,
  setVramGb,
  cpuCores,
  setCpuCores,
  ramGb,
  setRamGb,
  storageGb,
  setStorageGb,
  computeHours,
  setComputeHours,
  jobPriority,
  setJobPriority,
  disabled = false,
}) {
  const maxGpus = details.total_gpu_count || details.total_gpus || 8;
  const availGpus = details.remaining_gpu_count ?? details.available_gpus ?? maxGpus;
  const vramPerGpu = details.vram_per_gpu_gb || 24;
  const totalVram = details.total_vram_gb || maxGpus * vramPerGpu;
  const availVram = details.remaining_vram_gb ?? details.available_vram_gb ?? totalVram;
  const availCpu = details.remaining_cpu_cores ?? details.available_cpu_cores ?? details.total_cpu_cores ?? 64;
  const availRam = details.remaining_ram_gb ?? details.available_ram_gb ?? details.total_ram_gb ?? 256;
  const availStorage = details.remaining_storage_gb ?? details.available_storage_gb ?? details.total_storage_gb ?? 2000;

  const compatWarnings = [];
  if (gpuCount > availGpus) compatWarnings.push(`Only ${availGpus} GPU(s) free now.`);
  if (vramGb > availVram) compatWarnings.push(`Requested VRAM exceeds ${availVram} GB available.`);
  if (cpuCores > availCpu) compatWarnings.push(`Requested CPU cores exceed ${availCpu} free.`);
  if (ramGb > availRam) compatWarnings.push(`Requested RAM exceeds ${availRam} GB free.`);
  if (storageGb > availStorage) compatWarnings.push(`Requested storage exceeds ${availStorage} GB free.`);

  return (
    <div className="space-y-4">
      {/* Visual GPU Node Grid */}
      <div className="rounded-xl border border-indigo-200/80 bg-gradient-to-br from-navy-950 via-indigo-950 to-slate-900 p-4 text-white">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-300">
              {details.gpu_model || "Compute Cluster Nodes"}
            </p>
            <p className="text-sm font-bold">
              {availGpus} / {maxGpus} GPUs Available • {vramPerGpu} GB VRAM/GPU
            </p>
          </div>
          <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-400/30">
            {availGpus > 0 ? "Cluster Online" : "Fully Allocated"}
          </span>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 xs:grid-cols-4 md:grid-cols-8">
          {Array.from({ length: Math.min(maxGpus, 16) }, (_, idx) => {
            const nodeNum = idx + 1;
            const isFree = nodeNum <= availGpus;
            const isPicked = isFree && nodeNum <= gpuCount;
            return (
              <button
                key={nodeNum}
                type="button"
                disabled={disabled || !isFree}
                onClick={() => {
                  setGpuCount(nodeNum);
                  setVramGb(nodeNum * vramPerGpu);
                }}
                className={`flex flex-col items-center justify-center rounded-lg border py-2 text-[11px] font-bold transition ${
                  isPicked
                    ? "border-indigo-400 bg-indigo-500 text-white shadow-sm ring-2 ring-indigo-300/60"
                    : isFree
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:bg-indigo-500/30"
                    : "border-slate-700 bg-slate-800/70 text-slate-500 cursor-not-allowed"
                }`}
              >
                <Cpu className="h-3.5 w-3.5" />
                <span className="mt-0.5">GPU {nodeNum}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 text-[11px] text-indigo-200 sm:grid-cols-4">
          <div className="rounded-lg bg-white/5 px-2.5 py-1.5">
            <span className="text-indigo-300">VRAM Free</span>
            <p className="font-bold text-white">{availVram} GB</p>
          </div>
          <div className="rounded-lg bg-white/5 px-2.5 py-1.5">
            <span className="text-indigo-300">CPU Free</span>
            <p className="font-bold text-white">{availCpu} cores</p>
          </div>
          <div className="rounded-lg bg-white/5 px-2.5 py-1.5">
            <span className="text-indigo-300">RAM Free</span>
            <p className="font-bold text-white">{availRam} GB</p>
          </div>
          <div className="rounded-lg bg-white/5 px-2.5 py-1.5">
            <span className="text-indigo-300">NVMe Free</span>
            <p className="font-bold text-white">{availStorage} GB</p>
          </div>
        </div>
      </div>

      {/* Resource Configuration */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="flex items-center gap-1 text-xs font-medium text-slate-600">
            <Cpu className="h-3.5 w-3.5 text-indigo-600" /> GPUs to Reserve
          </label>
          <input
            type="number"
            min={1}
            max={Math.max(1, availGpus)}
            value={gpuCount}
            onChange={(e) => setGpuCount(Math.max(1, Number(e.target.value)))}
            disabled={disabled}
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="flex items-center gap-1 text-xs font-medium text-slate-600">
            <Layers className="h-3.5 w-3.5 text-indigo-600" /> VRAM (GB)
          </label>
          <input
            type="number"
            min={1}
            value={vramGb}
            onChange={(e) => setVramGb(Math.max(1, Number(e.target.value)))}
            disabled={disabled}
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="flex items-center gap-1 text-xs font-medium text-slate-600">
            <MemoryStick className="h-3.5 w-3.5 text-indigo-600" /> CPU Cores
          </label>
          <input
            type="number"
            min={1}
            value={cpuCores}
            onChange={(e) => setCpuCores(Math.max(1, Number(e.target.value)))}
            disabled={disabled}
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="text-xs font-medium text-slate-600">System RAM (GB)</label>
          <input
            type="number"
            min={1}
            value={ramGb}
            onChange={(e) => setRamGb(Math.max(1, Number(e.target.value)))}
            disabled={disabled}
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="flex items-center gap-1 text-xs font-medium text-slate-600">
            <HardDrive className="h-3.5 w-3.5 text-indigo-600" /> Storage (GB)
          </label>
          <input
            type="number"
            min={1}
            value={storageGb}
            onChange={(e) => setStorageGb(Math.max(1, Number(e.target.value)))}
            disabled={disabled}
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="flex items-center gap-1 text-xs font-medium text-slate-600">
            <Zap className="h-3.5 w-3.5 text-indigo-600" /> Duration (Hours)
          </label>
          <input
            type="number"
            min={1}
            max={168}
            value={computeHours}
            onChange={(e) => setComputeHours(Math.max(1, Number(e.target.value)))}
            disabled={disabled}
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
        </div>
      </div>

      {/* Job priority pills */}
      <div>
        <span className="text-xs font-medium text-slate-600">Scheduling Priority</span>
        <div className="mt-1.5 grid gap-2 sm:grid-cols-3">
          {PRIORITIES.map((p) => (
            <button
              key={p.id}
              type="button"
              disabled={disabled}
              onClick={() => setJobPriority(p.id)}
              className={`rounded-xl border px-3 py-2 text-left transition ${
                jobPriority === p.id
                  ? "border-indigo-600 bg-indigo-50 text-indigo-900 ring-1 ring-indigo-500"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              <p className="text-xs font-bold">{p.label}</p>
              <p className="text-[11px] opacity-80">{p.desc}</p>
            </button>
          ))}
        </div>
      </div>

      {compatWarnings.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
          {compatWarnings.map((w) => (
            <p key={w}>• {w}</p>
          ))}
        </div>
      )}
    </div>
  );
}

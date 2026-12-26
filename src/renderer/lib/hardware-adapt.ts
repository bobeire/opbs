/**
 * Renderer-side form state/conversion for ReDeploy-style hardware adaptation
 * (`hardwareAdapt` on restore configs). The main-process restore engine/
 * hardware-adapt validation remains authoritative.
 */

export interface HardwareAdaptPayload {
  driverPaths: string[];
  allowUnsignedDrivers?: boolean;
  repairBootCriticalServices?: boolean;
  resetPnpDevices?: boolean;
  refreshBootFiles?: boolean;
  bootFirmware?: 'uefi' | 'bios';
  bootPartitionRoot?: string;
  windowsRoot?: string;
  timeoutMs?: number;
}

export interface HardwareAdaptForm {
  enabled: boolean;
  driverPaths: string[];
  allowUnsignedDrivers: boolean;
  repairBootCriticalServices: boolean;
  resetPnpDevices: boolean;
  refreshBootFiles: boolean;
  bootFirmware: '' | 'uefi' | 'bios';
  windowsRoot: string;
  bootPartitionRoot: string;
  timeoutSeconds: string;
}

export function defaultHardwareAdaptForm(): HardwareAdaptForm {
  return {
    enabled: false,
    driverPaths: [],
    allowUnsignedDrivers: false,
    repairBootCriticalServices: false,
    resetPnpDevices: false,
    refreshBootFiles: false,
    bootFirmware: '',
    windowsRoot: '',
    bootPartitionRoot: '',
    timeoutSeconds: ''
  };
}

export function hardwareAdaptFormFromConfig(config: unknown): HardwareAdaptForm {
  const form = defaultHardwareAdaptForm();
  if (!config || typeof config !== 'object') return form;
  const raw = config as Record<string, unknown>;
  form.enabled = true;
  form.driverPaths = Array.isArray(raw.driverPaths)
    ? raw.driverPaths.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
    : [];
  form.allowUnsignedDrivers = raw.allowUnsignedDrivers === true;
  form.repairBootCriticalServices = raw.repairBootCriticalServices === true;
  form.resetPnpDevices = raw.resetPnpDevices === true;
  form.refreshBootFiles = raw.refreshBootFiles === true;
  form.bootFirmware =
    raw.bootFirmware === 'uefi' || raw.bootFirmware === 'bios' ? raw.bootFirmware : '';
  form.windowsRoot = typeof raw.windowsRoot === 'string' ? raw.windowsRoot : '';
  form.bootPartitionRoot =
    typeof raw.bootPartitionRoot === 'string' ? raw.bootPartitionRoot : '';
  form.timeoutSeconds =
    typeof raw.timeoutMs === 'number' && Number.isFinite(raw.timeoutMs) && raw.timeoutMs > 0
      ? String(Math.round(raw.timeoutMs / 1000))
      : '';
  return form;
}

export function hardwareAdaptPayload(form: HardwareAdaptForm): HardwareAdaptPayload | undefined {
  if (!form.enabled) return undefined;
  const timeout = Number(form.timeoutSeconds.trim());
  const timeoutMs =
    form.timeoutSeconds.trim() && Number.isFinite(timeout) && timeout > 0
      ? Math.round(timeout * 1000)
      : undefined;
  return {
    driverPaths: [...form.driverPaths],
    ...(form.allowUnsignedDrivers ? { allowUnsignedDrivers: true } : {}),
    ...(form.repairBootCriticalServices ? { repairBootCriticalServices: true } : {}),
    ...(form.resetPnpDevices ? { resetPnpDevices: true } : {}),
    ...(form.refreshBootFiles ? { refreshBootFiles: true } : {}),
    ...(form.bootFirmware ? { bootFirmware: form.bootFirmware } : {}),
    ...(form.bootPartitionRoot.trim() ? { bootPartitionRoot: form.bootPartitionRoot.trim() } : {}),
    ...(form.windowsRoot.trim() ? { windowsRoot: form.windowsRoot.trim() } : {}),
    ...(timeoutMs !== undefined ? { timeoutMs } : {})
  };
}

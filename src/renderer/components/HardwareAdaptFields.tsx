import { useI18n } from '../lib/i18n/I18nProvider';
import type { HardwareAdaptForm } from '../lib/hardware-adapt';

interface HardwareAdaptFieldsProps {
  value: HardwareAdaptForm;
  onChange: (next: HardwareAdaptForm) => void;
}

export function HardwareAdaptFields({ value, onChange }: HardwareAdaptFieldsProps) {
  const { t } = useI18n();

  const set = (patch: Partial<HardwareAdaptForm>): void => onChange({ ...value, ...patch });

  const addFolder = async (): Promise<void> => {
    const picked = await window.electronAPI.selectDirectory({
      title: t('adapt.addFolder')
    });
    if (picked && !value.driverPaths.includes(picked)) {
      set({ driverPaths: [...value.driverPaths, picked] });
    }
  };

  const addInf = async (): Promise<void> => {
    const picked = await window.electronAPI.selectFile({
      title: t('adapt.addInf'),
      filters: [{ name: 'INF', extensions: ['inf'] }]
    });
    if (picked && !value.driverPaths.includes(picked)) {
      set({ driverPaths: [...value.driverPaths, picked] });
    }
  };

  return (
    <div className="hardware-adapt-fields">
      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={value.enabled}
          onChange={(e) => set({ enabled: e.target.checked })}
        />
        {t('adapt.enable')}
      </label>
      <p className="field-hint">{t('adapt.hint')}</p>
      <p className="field-hint">{t('adapt.warning')}</p>

      {value.enabled && (
        <>
          <div className="setting-item">
            <label>{t('adapt.driverPaths')}</label>
            <div className="builder-hint-row">
              <button type="button" className="btn-secondary btn-small" onClick={() => void addFolder()}>
                {t('adapt.addFolder')}
              </button>
              <button type="button" className="btn-secondary btn-small" onClick={() => void addInf()}>
                {t('adapt.addInf')}
              </button>
            </div>
            {value.driverPaths.length === 0 ? (
              <p className="error-text">{t('adapt.noPaths')}</p>
            ) : (
              <ul className="adapt-path-list">
                {value.driverPaths.map((driverPath) => (
                  <li key={driverPath}>
                    <code>{driverPath}</code>
                    <button
                      type="button"
                      className="btn-secondary btn-small"
                      onClick={() =>
                        set({ driverPaths: value.driverPaths.filter((p) => p !== driverPath) })
                      }
                    >
                      {t('adapt.remove')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="setting-item">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={value.allowUnsignedDrivers}
                onChange={(e) => set({ allowUnsignedDrivers: e.target.checked })}
              />
              {t('adapt.unsigned')}
            </label>
            {value.allowUnsignedDrivers && (
              <p className="field-hint">{t('adapt.unsignedWarn')}</p>
            )}
          </div>

          <div className="setting-item">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={value.repairBootCriticalServices}
                onChange={(e) => set({ repairBootCriticalServices: e.target.checked })}
              />
              {t('adapt.repairBootServices')}
            </label>
          </div>

          <div className="setting-item">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={value.refreshBootFiles}
                onChange={(e) => set({ refreshBootFiles: e.target.checked })}
              />
              {t('adapt.refreshBoot')}
            </label>
            {value.refreshBootFiles && (
              <div className="builder-grid">
                <div className="builder-row">
                  <label>{t('adapt.firmware')}</label>
                  <select
                    value={value.bootFirmware}
                    onChange={(e) =>
                      set({
                        bootFirmware:
                          e.target.value === 'uefi' || e.target.value === 'bios'
                            ? e.target.value
                            : ''
                      })
                    }
                  >
                    <option value="">{t('adapt.firmwareAuto')}</option>
                    <option value="uefi">UEFI</option>
                    <option value="bios">BIOS</option>
                  </select>
                </div>
                <div className="builder-row">
                  <label>{t('adapt.bootRoot')}</label>
                  <input
                    type="text"
                    value={value.bootPartitionRoot}
                    onChange={(e) => set({ bootPartitionRoot: e.target.value })}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="setting-item">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={value.resetPnpDevices}
                onChange={(e) => set({ resetPnpDevices: e.target.checked })}
              />
              {t('adapt.resetPnp')}
            </label>
            {value.resetPnpDevices && <p className="field-hint">{t('adapt.resetPnpWarn')}</p>}
          </div>

          <div className="setting-item">
            <label>{t('adapt.windowsRoot')}</label>
            <input
              type="text"
              value={value.windowsRoot}
              onChange={(e) => set({ windowsRoot: e.target.value })}
            />
          </div>

          <div className="setting-item">
            <label>{t('adapt.timeout')}</label>
            <input
              type="number"
              min={1}
              value={value.timeoutSeconds}
              onChange={(e) => set({ timeoutSeconds: e.target.value })}
            />
          </div>
        </>
      )}
    </div>
  );
}

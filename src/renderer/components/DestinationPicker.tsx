import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useI18n } from '../lib/i18n/I18nProvider';
import type { MessageKey } from '../lib/i18n/catalog';
import {
  destinationProviderForValue,
  destinationProvidersFromSettings,
  type CloudSettingsLike,
  type DestinationProviderId
} from '../lib/destination-picker';

interface DestinationPickerProps {
  value: string;
  onChange: (value: string) => void;
  onBrowse?: () => void | Promise<void>;
  allowLocal?: boolean;
  allowCloud?: boolean;
  disabled?: boolean;
  placeholder?: string;
  browseLabel?: string;
  rightSlot?: ReactNode;
}

/**
 * Destination entry with one-click choices for the cloud profiles configured
 * in Settings. The text input stays editable for custom paths/URIs.
 */
export default function DestinationPicker({
  value,
  onChange,
  onBrowse,
  allowLocal = true,
  allowCloud = true,
  disabled = false,
  placeholder,
  browseLabel,
  rightSlot
}: DestinationPickerProps) {
  const { t } = useI18n();
  const [settings, setSettings] = useState<CloudSettingsLike | null>(null);
  const [unconfigured, setUnconfigured] = useState<DestinationProviderId | null>(null);

  useEffect(() => {
    let alive = true;
    void window.electronAPI
      .getSettings()
      .then((loaded) => {
        if (alive) setSettings(loaded ?? null);
      })
      .catch(() => {
        /* picker still works as a plain URI input */
      });
    return () => {
      alive = false;
    };
  }, []);

  const providers = useMemo(
    () =>
      destinationProvidersFromSettings(settings).filter(
        (provider) => (provider.id === 'local' ? allowLocal : allowCloud)
      ),
    [settings, allowLocal, allowCloud]
  );
  const active = destinationProviderForValue(value);
  const activeProvider = providers.find((provider) => provider.id === active);
  const needsConfig =
    allowCloud && active !== 'local' && activeProvider && !activeProvider.configured
      ? activeProvider
      : null;

  const choose = (id: DestinationProviderId): void => {
    if (id === 'local') {
      setUnconfigured(null);
      if (onBrowse) void onBrowse();
      return;
    }
    const provider = providers.find((p) => p.id === id);
    if (!provider) return;
    if (provider.configured && provider.uri) {
      setUnconfigured(null);
      onChange(provider.uri);
    } else {
      setUnconfigured(id);
    }
  };

  return (
    <div className="destination-picker">
      <div className="destination-picker-providers" role="group" aria-label={t('destinationPicker.choose')}>
        {providers.map((provider) => (
          <button
            key={provider.id}
            type="button"
            className={`destination-chip${active === provider.id ? ' active' : ''}${
              provider.id !== 'local' && !provider.configured ? ' needs-config' : ''
            }`}
            disabled={disabled}
            title={provider.configured ? provider.uri ?? provider.settingsHint : provider.settingsHint}
            onClick={() => choose(provider.id)}
          >
            {t(provider.labelKey as MessageKey)}
          </button>
        ))}
      </div>
      <div className="path-input">
        <input
          type="text"
          value={value}
          disabled={disabled}
          onChange={(e) => {
            setUnconfigured(null);
            onChange(e.target.value);
          }}
          placeholder={placeholder}
        />
        {onBrowse && (
          <button type="button" onClick={() => void onBrowse()} disabled={disabled}>
            {browseLabel ?? t('wizard321.browse')}
          </button>
        )}
        {rightSlot}
      </div>
      {unconfigured && (
        <p className="field-hint destination-picker-note">
          {t('destinationPicker.notConfigured', {
            provider: t(
              (providers.find((p) => p.id === unconfigured)?.labelKey ?? 'destinationPicker.local') as MessageKey
            ),
            section:
              providers.find((p) => p.id === unconfigured)?.settingsHint ?? 'Settings → Cloud'
          })}
        </p>
      )}
      {!unconfigured && needsConfig && (
        <p className="field-hint destination-picker-note">
          {t('destinationPicker.notConfigured', {
            provider: t(needsConfig.labelKey as MessageKey),
            section: needsConfig.settingsHint
          })}
        </p>
      )}
      {active !== 'local' && activeProvider?.configured && activeProvider.uri && value === activeProvider.uri && (
        <p className="field-hint destination-picker-note">
          {t('destinationPicker.usingProfile', {
            provider: t(activeProvider.labelKey as MessageKey),
            detail: activeProvider.detail ?? ''
          })}
        </p>
      )}
    </div>
  );
}

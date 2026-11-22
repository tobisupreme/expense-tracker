import { setColorScheme, useColorScheme, useSystemIsDark, type ColorScheme } from '../colorScheme';
import { Icon, type IconName } from './Icon';

/** Light / Dark / System as a three-way segmented control (a radio group, so arrow keys work). */
export function ColorSchemeSwitcher() {
  const current = useColorScheme();
  const systemDark = useSystemIsDark();
  const options: { value: ColorScheme; label: string; icon: IconName }[] = [
    { value: 'system', label: 'System', icon: 'monitor' },
    { value: 'light', label: 'Light', icon: 'sun' },
    { value: 'dark', label: 'Dark', icon: 'moon' },
  ];
  return (
    <fieldset className="min-w-0 px-3 py-2.5">
      <legend className="float-left mb-2 text-sm font-semibold text-ink">Appearance</legend>
      <div className="clear-left flex gap-1 rounded-full bg-canvas p-1">
        {options.map((o) => (
          <label
            key={o.value}
            title={o.value === 'system' ? `System (currently ${systemDark ? 'dark' : 'light'})` : undefined}
            className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full py-1.5 text-[13px] font-medium text-text has-checked:bg-raised has-checked:font-semibold has-checked:text-ink has-focus-visible:outline-2 has-focus-visible:outline-blue"
          >
            <input type="radio" name="color-scheme" className="sr-only" checked={current === o.value} onChange={() => setColorScheme(o.value)} />
            <Icon name={o.icon} size={15} />
            {o.label}
          </label>
        ))}
      </div>
      {current === 'system' && <p className="mt-1.5 text-xs text-muted">Following your device, which is {systemDark ? 'dark' : 'light'} right now.</p>}
    </fieldset>
  );
}

import { useTheme } from 'next-themes';

const modes = [
  { value: 'system', label: '自动', icon: '◐', title: '跟随系统外观' },
  { value: 'light', label: '浅色', icon: '☀', title: '浅色模式' },
  { value: 'dark', label: '深色', icon: '☾', title: '深色模式' },
] as const;

export function ThemeSwitcher() {
  const { theme, setTheme } = useTheme();

  return (
    <div className="w2r-theme-switcher" role="group" aria-label="外观模式">
      {modes.map((mode) => (
        <button
          key={mode.value}
          type="button"
          className={theme === mode.value ? 'is-active' : ''}
          aria-pressed={theme === mode.value}
          aria-label={mode.title}
          title={mode.title}
          onClick={() => setTheme(mode.value)}
        >
          <span aria-hidden="true">{mode.icon}</span>
          <span>{mode.label}</span>
        </button>
      ))}
    </div>
  );
}

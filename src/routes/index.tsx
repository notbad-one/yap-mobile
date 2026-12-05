import { createFileRoute, Navigate } from '@tanstack/react-router';
import { useSettingsStore } from '@/stores/settingsStore';

export const Route = createFileRoute('/')({
  component: IndexRedirect,
});

function IndexRedirect() {
  const hydrated = useSettingsStore((s) => s.hydrated);
  const hasFolders = useSettingsStore((s) => s.musicFolders.length > 0);
  const onboardingCompleted = useSettingsStore((s) => Boolean(s.onboardingCompleted));

  if (!hydrated) {
    return <div className="h-full w-full bg-[#050506]" />;
  }

  return <Navigate to={hasFolders || onboardingCompleted ? '/tracks' : '/setup'} replace />;
}

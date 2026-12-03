'use client';
// SCHEDULE-3: the Schedule page. The editor itself is components/dashboard/schedule/ScheduleEditor.tsx, so onboarding
// v2's setup frame renders the same one (in its setup mode) for Rates and tee times.
import ScheduleEditor from '@/components/dashboard/schedule/ScheduleEditor';

export default function SchedulesPage() {
  return <ScheduleEditor />;
}

import type { MatchState, Team } from '@rcj/protocol';

/** Team colours for the UI and robot rings (not goal colours; robots may not be yellow/blue). */
export const TEAM_COLORS: Record<Team, string> = { home: '#a855f7', away: '#14b8a6' };

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** The clock as shown: counting down with timers, counting up without. */
export function displayClock(
  match: Pick<MatchState, 'config' | 'phase' | 'clockS' | 'breakS'>,
): string {
  const { config, phase } = match;
  if (phase === 'halftime') {
    return config.useTimers
      ? formatClock(config.breakDurationS - match.breakS)
      : formatClock(match.breakS);
  }
  return config.useTimers
    ? formatClock(config.halfDurationS - match.clockS)
    : formatClock(match.clockS);
}

export const PHASE_LABEL: Record<MatchState['phase'], string> = {
  setup: 'Setup',
  kickoff: 'Kick-off',
  playing: 'Playing',
  halftime: 'Half-time',
  finished: 'Full time',
};

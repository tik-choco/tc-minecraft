// Input validation. Values end up as separate argv entries (never a shell string),
// but we still reject anything that could be mistaken for an option or is clearly malformed.

export class InputError extends Error {}

export function parsePort(value, name = 'port') {
  const s = String(value ?? '').trim();
  if (!/^\d{1,5}$/.test(s)) throw new InputError(`${name} must be a number from 1 to 65535.`);
  const n = Number(s);
  if (n < 1 || n > 65535) throw new InputError(`${name} must be a number from 1 to 65535.`);
  return n;
}

// ASCII letters, digits and a few separators only; never a leading "-" (would look like an option).
const ROOM_RE = /^[A-Za-z0-9][A-Za-z0-9._:+=/~_-]{0,255}$/;

export function validateRoom(value) {
  const s = String(value ?? '').trim();
  if (s === '') throw new InputError('The room is empty. Ask the host for the room shown by `mistl tunnel room`.');
  if (!ROOM_RE.test(s)) {
    throw new InputError(
      'The room contains characters that are not allowed. Copy it again exactly as the host sent it (no spaces or quotes).',
    );
  }
  return s;
}

export function validateMemory(value) {
  const s = String(value ?? '').trim();
  if (!/^[1-9]\d{0,5}[MmGg]$/.test(s)) {
    throw new InputError('--memory must look like 2G or 2048M.');
  }
  return s.toUpperCase();
}

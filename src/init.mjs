// Create server/server.properties from the safe template. Never overwrites an existing file.

import { join } from 'node:path';
import { EULA_URL, checkServerProperties, parseProperties } from './properties.mjs';
import { SERVER_DOWNLOAD_URL } from './checks.mjs';

export function runInit({ dir, templatePath }, deps) {
  const target = join(dir, 'server.properties');
  const template = deps.readText(templatePath);
  if (template === null) {
    deps.print(`Template not found: ${templatePath}`);
    return 1;
  }

  deps.makeDir(dir);
  if (deps.createFile(target, template)) {
    deps.print(`Created ${target} from the safe template.`);
  } else {
    deps.print(`${target} already exists. It was left unchanged.`);
    const findings = checkServerProperties(parseProperties(deps.readText(target) ?? ''));
    if (findings.length === 0) {
      deps.print('Its settings look safe for this demo.');
    } else {
      deps.print('Edit these lines yourself:');
      for (const f of findings) deps.print(`  ${f.fix}    (${f.message})`);
      if (findings.some((f) => f.level === 'error')) return 1;
    }
  }

  deps.print(
    '',
    'Next:',
    `  1. Download the Minecraft Java Edition server yourself (${SERVER_DOWNLOAD_URL}) and save it as ${join(dir, 'server.jar')}.`,
    `  2. Read the Minecraft EULA (${EULA_URL}). Only if you agree, create ${join(dir, 'eula.txt')} with the line eula=true.`,
    '  3. Run `npm run check`, then `npm run host`.',
  );
  return 0;
}

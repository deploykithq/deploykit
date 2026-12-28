import { validateGameValues } from "@deploykit/shared";

import {
  allValues,
  resolveImage,
  substitutionValues,
} from "@/modules/game-servers/infrastructure/containers/game-server";
import { resolveVariables } from "@/shared/infrastructure/registry/template-variables";
import { DomainError } from "@/shared/domain/errors";
import { toRow } from "@/modules/game-servers/infrastructure/persistence/game-server.mapper";

import type { GameSpecT } from "@deploykit/shared";
import type { Game } from "@/modules/game-servers/domain/game";
import type { GameSettings } from "@/modules/game-servers/domain/game-settings";

type Errors = Record<string, string>;

const assertNone = (spec: GameSpecT, errors: Errors): void => {
  const messages = Object.entries(errors).map(([key, message]) => {
    const label = spec.variables.find((v) => v.key === key)?.label ?? key;
    return message.startsWith(label) ? message : `${label}: ${message}`;
  });
  if (messages.length > 0) throw new DomainError("BAD_REQUEST", messages.join("; "));
};

/** Validates with the same code as the web's form. */
export const formGameSettings: GameSettings = {
  forNew(game: Game, input) {
    const spec = game as GameSpecT;
    const { values, toGenerate, errors } = validateGameValues(spec, input, "create");
    assertNone(spec, errors);
    const generators = Object.fromEntries(
      toGenerate.map((key) => [key, spec.variables.find((v) => v.key === key)!.generator!]),
    );
    return { values, generated: resolveVariables(generators, { domain: "localhost" }) };
  },

  forChange(game: Game, input, current) {
    const spec = game as GameSpecT;
    const { values, errors } = validateGameValues(spec, input, "update", current);
    assertNone(spec, errors);
    return values;
  },

  imageOf(server) {
    const row = toRow(server);
    return resolveImage(row.spec, substitutionValues(row, allValues(row), server.ports));
  },
};

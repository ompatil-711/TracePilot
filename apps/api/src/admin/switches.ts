import type { DataSource } from "typeorm";
import { writeAudit } from "../audit/audit.js";
import { Switch, SWITCH_NAMES, type SwitchName } from "../db/entities/switch.js";
import { conflict } from "../http/errors.js";

export interface SwitchView {
  name: SwitchName;
  enabled: boolean;
  locked: boolean;
  updatedAt: string | null;
}

export interface Switches {
  isOn(name: SwitchName): Promise<boolean>;
  list(): Promise<SwitchView[]>;
  set(name: SwitchName, enabled: boolean, actorId: string): Promise<SwitchView>;
}

export function createSwitches(
  db: DataSource,
  allowedByEnv: Record<SwitchName, boolean>,
): Switches {
  const view = (name: SwitchName, row: Switch | null | undefined): SwitchView => ({
    name,
    enabled: allowedByEnv[name] && (row?.enabled ?? true),
    locked: !allowedByEnv[name],
    updatedAt: row?.updatedAt.toISOString() ?? null,
  });

  return {
    async isOn(name) {
      if (!allowedByEnv[name]) return false;
      return view(name, await db.getRepository(Switch).findOneBy({ name })).enabled;
    },

    async list() {
      const rows = await db.getRepository(Switch).find();
      return SWITCH_NAMES.map((name) =>
        view(
          name,
          rows.find((row) => row.name === name),
        ),
      );
    },

    async set(name, enabled, actorId) {
      if (!allowedByEnv[name]) {
        throw conflict("This is switched off in the server settings and cannot be changed here");
      }
      const row = { name, enabled, updatedAt: new Date(), updatedById: actorId };
      await db.transaction(async (manager) => {
        await manager.upsert(Switch, row, ["name"]);
        await writeAudit(manager, {
          action: enabled ? "switch.turned_on" : "switch.turned_off",
          actorId,
          targetType: "switch",
          targetId: name,
        });
      });
      return view(name, row);
    },
  };
}

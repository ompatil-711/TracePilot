import { Check, Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from "typeorm";
import { User } from "./user.js";

export const SWITCH_NAMES = ["demo", "tester_signup", "tester_ingest", "tester_ai"] as const;
export type SwitchName = (typeof SWITCH_NAMES)[number];

@Entity("switches")
@Check("switches_name_check", `"name" IN ('demo', 'tester_signup', 'tester_ingest', 'tester_ai')`)
export class Switch {
  @PrimaryColumn({ type: "varchar", length: 32 })
  name!: SwitchName;

  @Column({ type: "boolean" })
  enabled!: boolean;

  @Column({ name: "updated_at", type: "timestamptz" })
  updatedAt!: Date;

  @Column({ name: "updated_by", type: "uuid", nullable: true })
  updatedById!: string | null;

  @ManyToOne(() => User, { onDelete: "SET NULL" })
  @JoinColumn({ name: "updated_by" })
  updatedBy?: User | null;
}

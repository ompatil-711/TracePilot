import { Check, Column, Entity, PrimaryColumn } from "typeorm";

export const USAGE_KINDS = ["events", "explain", "embed"] as const;
export type UsageKind = (typeof USAGE_KINDS)[number];

@Entity("usage_counters")
@Check("usage_counters_kind_check", `"kind" IN ('events', 'explain', 'embed')`)
@Check("usage_counters_count_check", `"count" >= 0`)
export class UsageCounter {
  @PrimaryColumn({ type: "varchar", length: 80 })
  scope!: string;

  @PrimaryColumn({ type: "varchar", length: 16 })
  kind!: UsageKind;

  @PrimaryColumn({ type: "date" })
  day!: string;

  @Column({ type: "integer", default: 0 })
  count!: number;
}

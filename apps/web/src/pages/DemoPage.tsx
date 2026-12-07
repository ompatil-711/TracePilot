import { ServerStatus } from "../wake/ServerStatus";

export function DemoPage() {
  return (
    <section className="page py-20">
      <div className="glass-strong mx-auto max-w-3xl p-8 sm:p-12">
        <div className="pill">
          <ServerStatus />
        </div>
        <h1 className="hero-title mt-6 text-[clamp(36px,4.4vw,56px)] leading-[1.05]">
          Guided demo
        </h1>
        <p className="mt-4 max-w-2xl text-[17px] text-ink-soft">
          Break a sample shop on purpose and watch the errors arrive as issues. The buttons arrive
          in the next update.
        </p>
      </div>
    </section>
  );
}

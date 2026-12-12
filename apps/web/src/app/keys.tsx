import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { authProblem, KEY_NAME_MAX } from "../auth/auth-logic";
import { projectsApi, type CreatedKey } from "../lib/endpoints";
import { sdkSnippet } from "./settings-logic";

export const INPUT =
  "h-10 min-w-0 flex-1 rounded-md border border-rule-strong bg-paper px-3 text-[14px] text-ink";

export function keysQueryKey(projectId: string) {
  return ["project", projectId, "keys"] as const;
}

export function Problem({ error }: { error: unknown }) {
  return (
    <p role="alert" className="mt-2 text-[13px] text-signal">
      {authProblem(error)}
    </p>
  );
}

export function CreateKeyForm({
  projectId,
  onCreated,
  defaultName = "",
}: {
  projectId: string;
  onCreated: (created: CreatedKey) => void;
  defaultName?: string;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(defaultName);

  const create = useMutation({
    mutationFn: () => projectsApi.createKey(projectId, name.trim()),
    onSuccess: (data) => {
      setName(defaultName);
      onCreated(data);
      void queryClient.invalidateQueries({ queryKey: keysQueryKey(projectId) });
    },
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (name.trim()) create.mutate();
  }

  return (
    <form onSubmit={onSubmit} noValidate>
      <label htmlFor="key-name" className="block text-[13px] text-ink-soft">
        Key name
      </label>
      <div className="mt-1 flex flex-wrap gap-3">
        <input
          id="key-name"
          value={name}
          maxLength={KEY_NAME_MAX}
          placeholder="production server"
          onChange={(event) => setName(event.target.value)}
          className={INPUT}
        />
        <button
          type="submit"
          disabled={create.isPending || !name.trim()}
          className="btn btn-primary disabled:opacity-60"
        >
          {create.isPending ? "Creating…" : "Create key"}
        </button>
      </div>
      {create.isError ? <Problem error={create.error} /> : null}
    </form>
  );
}

export function NewKeyReveal({
  created,
  service,
  onDone,
}: {
  created: CreatedKey;
  service: string;
  onDone?: () => void;
}) {
  const [copied, setCopied] = useState<"key" | "snippet" | null>(null);
  const snippet = sdkSnippet(window.location.origin, service);

  async function copy(what: "key" | "snippet", text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
    } catch {
      setCopied(null);
    }
  }

  return (
    <div
      role="region"
      aria-label="New API key"
      className="rounded-lg border border-ok/50 bg-ok-wash p-4"
    >
      <p className="text-[14px] text-ink">
        Copy this key now. TracePilot stores only a hash, so it is never shown again.
      </p>
      <label htmlFor="new-key" className="mt-3 block text-[13px] text-ink-soft">
        API key
      </label>
      <div className="mt-1 flex flex-wrap gap-3">
        <input
          id="new-key"
          readOnly
          value={created.key}
          onFocus={(event) => event.target.select()}
          className={`${INPUT} font-mono`}
        />
        <button
          type="button"
          onClick={() => void copy("key", created.key)}
          className="btn btn-secondary"
        >
          {copied === "key" ? "Copied" : "Copy key"}
        </button>
      </div>
      <p className="mt-4 text-[13px] text-ink-soft">
        Put it in your app&apos;s environment as <code className="font-mono">TRACEPILOT_KEY</code>,
        then add the SDK:
      </p>
      <pre className="mt-2 overflow-x-auto rounded-md border border-rule bg-paper p-4 text-[13px] leading-[1.7]">
        <code>{snippet}</code>
      </pre>
      <div className="mt-4 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => void copy("snippet", snippet)}
          className="btn btn-secondary"
        >
          {copied === "snippet" ? "Copied" : "Copy code"}
        </button>
        {onDone ? (
          <button type="button" onClick={onDone} className="btn btn-primary">
            I have saved the key
          </button>
        ) : null}
      </div>
      <p aria-live="polite" className="sr-only">
        {copied ? `${copied === "key" ? "Key" : "Code"} copied` : ""}
      </p>
    </div>
  );
}

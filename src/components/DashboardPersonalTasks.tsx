import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Bell, ListTodo, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

const PRIORITIES = ["High", "Normal", "Low"] as const;
type Priority = (typeof PRIORITIES)[number];
type Task = {
  id: string;
  title: string;
  due: string;
  done: boolean;
  priority: Priority;
  remindAt?: number;
  reminded?: boolean;
};
type Filter = "All" | "Open" | "Completed";

function loadTasks(key: string): Task[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(value)
      ? value
          .filter(
            (task): task is Task =>
              task &&
              typeof task.id === "string" &&
              typeof task.title === "string" &&
              typeof task.due === "string" &&
              typeof task.done === "boolean",
          )
          .map((task) => ({
            ...task,
            priority: PRIORITIES.includes(task.priority) ? task.priority : "Normal",
          }))
      : [];
  } catch {
    return [];
  }
}

export function useDashboardTasks(storageKey: string, quietUntil: number) {
  const key = `${storageKey}:personal-tasks`;
  const [tasks, setTasks] = useState(() => loadTasks(key));

  const save = useCallback(
    (next: Task[]) => {
      setTasks(next);
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Continue to show the current browser session's tasks.
      }
    },
    [key],
  );

  useEffect(() => {
    if (quietUntil > Date.now()) return;
    const pending = tasks.filter(
      (task) => !task.done && !task.reminded && Number.isFinite(task.remindAt),
    );
    if (!pending.length) return;
    const first = Math.min(...pending.map((task) => task.remindAt!));
    const timer = window.setTimeout(
      () => {
        const due = pending.filter((task) => task.remindAt! <= Date.now());
        const notified = new Set(due.map((task) => task.id));
        if (!notified.size) {
          setTasks((current) => [...current]);
          return;
        }
        due.slice(0, 3).forEach((task) =>
          toast(`Task reminder: ${task.title}`, {
            description: `${task.priority} priority`,
          }),
        );
        if (due.length > 3) toast(`${due.length - 3} more task reminders are due`);
        save(tasks.map((task) => (notified.has(task.id) ? { ...task, reminded: true } : task)));
      },
      Math.min(2_147_000_000, Math.max(0, first - Date.now())),
    );
    return () => window.clearTimeout(timer);
  }, [tasks, quietUntil, save]);

  return { tasks, save };
}

export function DashboardPersonalTasks({
  model,
  today,
  id,
}: {
  model: ReturnType<typeof useDashboardTasks>;
  today: string;
  id: string;
}) {
  const { tasks, save } = model;
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [priority, setPriority] = useState<Priority>("Normal");
  const [reminder, setReminder] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("All");
  const [removed, setRemoved] = useState<Task | null>(null);
  const open = tasks.filter((task) => !task.done).length;
  const shown = tasks
    .filter((task) => filter === "All" || task.done === (filter === "Completed"))
    .sort(
      (a, b) =>
        Number(a.done) - Number(b.done) ||
        PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) ||
        (a.due || "9999").localeCompare(b.due || "9999"),
    );

  function resetForm() {
    setTitle("");
    setDue("");
    setPriority("Normal");
    setReminder("");
    setEditingId(null);
  }

  function edit(task: Task) {
    setEditingId(task.id);
    setTitle(task.title);
    setDue(task.due);
    setPriority(task.priority);
    const when = task.remindAt === undefined ? null : new Date(task.remindAt);
    setReminder(
      when
        ? new Date(when.getTime() - when.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
        : "",
    );
    document.getElementById(`${id}-title`)?.focus();
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim()) return;
    const time = reminder ? new Date(reminder).getTime() : NaN;
    const existing = tasks.find((task) => task.id === editingId);
    const next: Task = {
      id: existing?.id ?? crypto.randomUUID(),
      title: title.trim(),
      due,
      done: existing?.done ?? false,
      priority,
      ...(Number.isFinite(time)
        ? { remindAt: time, reminded: existing?.remindAt === time && !!existing?.reminded }
        : {}),
    };
    save(
      existing ? tasks.map((task) => (task.id === existing.id ? next : task)) : [next, ...tasks],
    );
    if (!existing) setFilter("Open");
    resetForm();
  }

  return (
    <section
      id={id}
      aria-label="My tasks"
      className="mt-3 rounded-2xl border-2 border-info/35 bg-info-soft/30 p-4"
    >
      <div className="mb-3 flex items-center gap-2">
        <ListTodo className="size-5 text-info" aria-hidden />
        <h3 className="text-lg font-extrabold">My tasks</h3>
        <span className="ms-auto font-semibold text-muted-foreground">{open} open</span>
      </div>
      <form onSubmit={add} className="space-y-2">
        <label className="block text-sm font-bold">
          Task
          <input
            id={`${id}-title`}
            required
            maxLength={160}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="mt-1 w-full rounded-lg border bg-card px-3 py-2 text-base"
            placeholder="What do you need to do?"
          />
        </label>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex-1 text-sm font-bold">
            Due date (optional)
            <input
              type="date"
              value={due}
              onChange={(e) => setDue(e.target.value)}
              className="mt-1 block w-full rounded-lg border bg-card px-3 py-2 text-base"
            />
          </label>
          <label className="flex-1 text-sm font-bold">
            Importance
            <select
              className="mt-1 block w-full rounded-lg border bg-card px-3 py-2 text-base"
              value={priority}
              onChange={(event) => setPriority(event.target.value as Priority)}
            >
              {PRIORITIES.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="block text-sm font-bold">
          Remind me (optional)
          <input
            type="datetime-local"
            value={reminder}
            onChange={(event) => setReminder(event.target.value)}
            className="mt-1 block w-full rounded-lg border bg-card px-3 py-2 text-base"
          />
        </label>
        <div className="flex gap-2">
          <Button type="submit">{editingId ? "Save task" : "Add task"}</Button>
          {editingId && (
            <Button type="button" variant="outline" onClick={resetForm}>
              Cancel edit
            </Button>
          )}
        </div>
      </form>
      <div className="my-3 flex gap-2" aria-label="Filter tasks" role="group">
        {(["All", "Open", "Completed"] as const).map((item) => (
          <Button
            key={item}
            type="button"
            size="sm"
            variant={filter === item ? "default" : "outline"}
            aria-pressed={filter === item}
            onClick={() => setFilter(item)}
          >
            {item}
          </Button>
        ))}
      </div>
      {shown.length === 0 && (
        <p className="text-sm text-muted-foreground">No tasks in this view.</p>
      )}
      <ul className="space-y-2">
        {shown.map((task) => (
          <li key={task.id} className="flex items-center gap-2 rounded-lg border bg-card p-2">
            <label className="flex min-w-0 flex-1 items-center gap-2">
              <input
                type="checkbox"
                className="size-5 shrink-0 accent-primary"
                checked={task.done}
                onChange={() =>
                  save(
                    tasks.map((entry) =>
                      entry.id === task.id ? { ...entry, done: !entry.done } : entry,
                    ),
                  )
                }
              />
              <span className="min-w-0 break-words font-semibold">
                {task.title}
                <span
                  className={`ms-2 inline-block rounded-full px-2 py-0.5 text-xs font-extrabold ${task.priority === "High" ? "bg-danger-soft text-danger" : task.priority === "Low" ? "bg-muted text-muted-foreground" : "bg-info-soft text-info"}`}
                >
                  {task.priority}
                </span>
                {task.remindAt && !task.reminded && !task.done && (
                  <span className="flex items-center gap-1 text-xs text-info">
                    <Bell className="size-3" aria-hidden />
                    {new Date(task.remindAt).toLocaleString()}
                  </span>
                )}
                {task.due && (
                  <time
                    dateTime={task.due}
                    className={
                      !task.done && task.due < today
                        ? "block text-xs font-bold text-danger"
                        : "block text-xs text-muted-foreground"
                    }
                  >
                    {!task.done && task.due < today ? "Overdue · " : "Due · "}
                    {task.due}
                  </time>
                )}
              </span>
            </label>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={`Edit ${task.title}`}
              onClick={() => edit(task)}
            >
              <Pencil className="size-4" />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={`Remove ${task.title}`}
              onClick={() => {
                setRemoved(task);
                if (editingId === task.id) resetForm();
                save(tasks.filter((entry) => entry.id !== task.id));
              }}
            >
              <Trash2 className="size-4 text-danger" />
            </Button>
          </li>
        ))}
      </ul>
      {removed && (
        <div className="mt-2 flex items-center gap-2 text-sm" role="status">
          Task removed
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              save([removed, ...tasks]);
              setRemoved(null);
            }}
          >
            Undo
          </Button>
        </div>
      )}
    </section>
  );
}

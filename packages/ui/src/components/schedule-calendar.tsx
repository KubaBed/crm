"use client";

import { cn } from "@crm/ui/lib/utils";
import {
	DndContext,
	type DragEndEvent,
	DragOverlay,
	PointerSensor,
	pointerWithin,
	useDraggable,
	useDroppable,
	useSensor,
	useSensors,
} from "@dnd-kit/core";
import { cva, type VariantProps } from "class-variance-authority";
import { type ReactNode, useId, useState } from "react";

const scheduleItemVariants = cva(
	"flex w-full min-w-0 cursor-pointer flex-col gap-1 rounded-md border p-2 text-left text-foreground text-xs/4 transition-colors focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-pressed:border-foreground aria-pressed:ring-1 aria-pressed:ring-foreground",
	{
		variants: {
			tone: {
				plain: "border-border bg-card hover:border-ring",
				draft: "border-muted-foreground/40 border-dashed bg-card hover:border-ring",
				waiting: "border-warning/40 bg-warning/10 hover:border-warning",
				live: "border-primary bg-primary/20 hover:border-ring",
				failed: "border-destructive bg-destructive/10 hover:border-ring",
				done: "border-transparent bg-foreground/5 text-muted-foreground hover:border-border",
			},
		},
		defaultVariants: { tone: "plain" },
	},
);

export type ScheduleTone = NonNullable<
	VariantProps<typeof scheduleItemVariants>["tone"]
>;

const AUTO_SCROLL = { threshold: { x: 0, y: 0.06 }, acceleration: 5 };

export function ScheduleProvider({
	onDrop,
	renderOverlay,
	children,
}: {
	onDrop: (itemId: string, targetId: string) => void;
	renderOverlay: (itemId: string) => ReactNode;
	children: ReactNode;
}) {
	const id = useId();
	const [active, setActive] = useState<string | null>(null);
	const sensors = useSensors(
		useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
	);

	const onDragEnd = (event: DragEndEvent) => {
		setActive(null);
		if (event.over) onDrop(String(event.active.id), String(event.over.id));
	};

	return (
		<DndContext
			id={id}
			sensors={sensors}
			collisionDetection={pointerWithin}
			autoScroll={AUTO_SCROLL}
			onDragStart={(event) => setActive(String(event.active.id))}
			onDragCancel={() => setActive(null)}
			onDragEnd={onDragEnd}
		>
			{children}
			<DragOverlay dropAnimation={null}>
				{active ? renderOverlay(active) : null}
			</DragOverlay>
		</DndContext>
	);
}

export function ScheduleGrid({
	weekdays,
	children,
}: {
	weekdays: readonly string[];
	children: ReactNode;
}) {
	return (
		<div
			data-slot="schedule-grid"
			className="relative grid min-h-0 flex-1 auto-rows-[minmax(max-content,1fr)] grid-cols-[repeat(5,minmax(0,1.6fr))_repeat(2,minmax(0,0.9fr))] grid-rows-[2rem] overflow-y-auto rounded-lg border bg-card"
		>
			{weekdays.map((weekday) => (
				<div
					key={weekday}
					className="sticky top-0 z-10 border-b bg-card px-2 py-1.5 text-muted-foreground text-xs"
				>
					{weekday}
				</div>
			))}
			{children}
		</div>
	);
}

export function ScheduleDay({
	id,
	label,
	state,
	children,
}: {
	id: string;
	label: string;
	state: "past" | "today" | "open";
	children: ReactNode;
}) {
	const { setNodeRef, isOver } = useDroppable({ id, disabled: state !== "open" });

	return (
		<div
			ref={setNodeRef}
			data-slot="schedule-day"
			data-day={id}
			className={cn(
				"flex min-h-28 min-w-0 flex-col gap-1 border-r border-b p-1 nth-[7n]:border-r-0",
				state === "past" && "bg-muted/60",
				isOver && "bg-primary/15 ring-2 ring-ring ring-inset",
			)}
		>
			<span
				className={cn(
					"w-fit rounded-full px-1.5 py-0.5 text-muted-foreground text-xs tabular-nums",
					state === "today" && "bg-foreground text-background",
				)}
			>
				{label}
			</span>
			{children}
		</div>
	);
}

export function ScheduleTray({
	id,
	enabled,
	children,
}: {
	id: string;
	enabled: boolean;
	children: ReactNode;
}) {
	const { setNodeRef, isOver } = useDroppable({ id, disabled: !enabled });

	return (
		<div
			ref={setNodeRef}
			data-slot="schedule-tray"
			className={cn(
				"flex min-h-0 flex-1 flex-col rounded-lg border bg-card",
				isOver && "ring-2 ring-ring",
			)}
		>
			{children}
		</div>
	);
}

export function ScheduleItem({
	id,
	tone,
	selected,
	draggable,
	onSelect,
	children,
}: {
	id: string;
	tone: ScheduleTone;
	selected: boolean;
	draggable: boolean;
	onSelect: () => void;
	children: ReactNode;
}) {
	const { listeners, setNodeRef, isDragging } = useDraggable({
		id,
		disabled: !draggable,
	});

	return (
		<button
			ref={setNodeRef}
			type="button"
			data-slot="schedule-item"
			aria-pressed={selected}
			onClick={onSelect}
			className={cn(
				scheduleItemVariants({ tone }),
				draggable && "touch-manipulation active:cursor-grabbing",
				isDragging && "opacity-40",
			)}
			{...listeners}
		>
			{children}
		</button>
	);
}

export function ScheduleItemPreview({
	tone,
	children,
}: {
	tone: ScheduleTone;
	children: ReactNode;
}) {
	return (
		<div className={cn(scheduleItemVariants({ tone }), "bg-card shadow-lg")}>
			{children}
		</div>
	);
}

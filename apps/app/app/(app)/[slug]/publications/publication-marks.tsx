import Chat from "@carbon/icons-react/es/Chat";
import CheckmarkFilled from "@carbon/icons-react/es/CheckmarkFilled";
import CheckmarkOutline from "@carbon/icons-react/es/CheckmarkOutline";
import CircleDash from "@carbon/icons-react/es/CircleDash";
import Document from "@carbon/icons-react/es/Document";
import Edit from "@carbon/icons-react/es/Edit";
import Idea from "@carbon/icons-react/es/Idea";
import LogoFacebook from "@carbon/icons-react/es/LogoFacebook";
import LogoInstagram from "@carbon/icons-react/es/LogoInstagram";
import LogoLinkedin from "@carbon/icons-react/es/LogoLinkedin";
import Pending from "@carbon/icons-react/es/Pending";
import Time from "@carbon/icons-react/es/Time";
import { Badge } from "@crm/ui/components/badge";
import { type CarbonIcon, Icon } from "@crm/ui/components/icon";
import type { ScheduleTone } from "@crm/ui/components/schedule-calendar";
import {
	CHANNEL_LABEL,
	CHANNELS,
	type Channel,
	channelNames,
	type PublicationCard,
	STATUS_LABEL,
	type Status,
} from "@/lib/publications";

export const CHANNEL_ICON = {
	BLOG: Document,
	FACEBOOK: LogoFacebook,
	INSTAGRAM: LogoInstagram,
	STORY: CircleDash,
	LINKEDIN: LogoLinkedin,
} satisfies Record<Channel, CarbonIcon>;

const STATUS_ICON = {
	IDEA: Idea,
	DRAFT: Edit,
	REVIEW: Pending,
	APPROVED: CheckmarkOutline,
	SCHEDULED: Time,
	PUBLISHED: CheckmarkFilled,
	EXPIRED: Time,
} satisfies Record<Status, CarbonIcon>;

export const STATUS_TONE = {
	IDEA: "draft",
	DRAFT: "draft",
	REVIEW: "waiting",
	APPROVED: "plain",
	SCHEDULED: "live",
	PUBLISHED: "done",
	EXPIRED: "done",
} satisfies Record<Status, ScheduleTone>;

export function StatusBadge({ status }: { status: Status }) {
	return (
		<Badge variant={status === "SCHEDULED" ? "default" : "outline"}>
			<Icon icon={STATUS_ICON[status]} data-icon="inline-start" />
			{STATUS_LABEL[status]}
		</Badge>
	);
}

export function ChannelIcons({ items }: { items: readonly PublicationCard[] }) {
	return (
		<span className="ml-auto flex items-center gap-1">
			{CHANNELS.filter((channel) =>
				items.some((item) => item.channel === channel),
			).map((channel) => (
				<Icon key={channel} icon={CHANNEL_ICON[channel]} className="size-3.5" />
			))}
			<span className="sr-only">{channelNames(items, CHANNEL_LABEL)}</span>
		</span>
	);
}

export function OpenComments({ items }: { items: readonly PublicationCard[] }) {
	const count = items.reduce((total, item) => total + item.openComments, 0);
	if (!count) return null;
	return (
		<span className="flex items-center gap-0.5 tabular-nums">
			<Icon icon={Chat} className="size-3.5" />
			{count}
			<span className="sr-only">otwarte uwagi</span>
		</span>
	);
}

export function CardFace({
	items,
	showTime = true,
}: {
	items: readonly PublicationCard[];
	showTime?: boolean;
}) {
	const [first] = items;
	if (!first) return null;
	return (
		<>
			<span className="flex min-w-0 flex-wrap items-center gap-1.5">
				<Icon icon={STATUS_ICON[first.status]} className="size-3.5 shrink-0" />
				<span className="sr-only">{STATUS_LABEL[first.status]}</span>
				{showTime && first.time ? (
					<span className="tabular-nums">{first.time}</span>
				) : null}
				<OpenComments items={items} />
				<ChannelIcons items={items} />
			</span>
			<span className="line-clamp-2 font-medium">{first.title}</span>
		</>
	);
}

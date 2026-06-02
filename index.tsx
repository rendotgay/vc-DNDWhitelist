import { definePluginSettings } from "@api/Settings";
import { addContextMenuPatch, removeContextMenuPatch } from "@api/ContextMenu";
import definePlugin, { OptionType } from "@utils/types";
import { UserStore, FluxDispatcher, React, Menu, SelectedChannelStore, WindowStore } from "@webpack/common";
import { findByProps, findByCode } from "@webpack";

const settings = definePluginSettings({
    whitelistedIds: {
        type: OptionType.STRING,
        description: "Comma-separated list of User and Channel IDs to whitelist",
        default: ""
    }
});

export default definePlugin({
    name: "DNDWhitelist",
    description: "Forces desktop notifications and sounds for specific users or channels, even when in Do Not Disturb.",
    authors: [{ name: "ren", id: 163734654040539136n }],

    // Bind the settings object to the plugin
    settings,

    start() {
        console.log("DNDWhitelist started!");
        this.handleMessage = this.handleMessage.bind(this);
        this.patchContextMenu = this.patchContextMenu.bind(this);

        FluxDispatcher.subscribe("MESSAGE_CREATE", this.handleMessage);

        // Hook into User and Channel right-click menus
        addContextMenuPatch("user-context", this.patchContextMenu);
        addContextMenuPatch("channel-context", this.patchContextMenu);
    },

    stop() {
        console.log("DNDWhitelist stopped!");
        FluxDispatcher.unsubscribe("MESSAGE_CREATE", this.handleMessage);

        removeContextMenuPatch("user-context", this.patchContextMenu);
        removeContextMenuPatch("channel-context", this.patchContextMenu);
    },

    patchContextMenu(children: any[], props: any) {
        // Extract the ID depending on if a user or a channel was right-clicked
        const targetId = props.user?.id || props.channel?.id;
        if (!targetId) return;

        // Read current whitelist and filter out empty strings
        const currentString = settings.store.whitelistedIds || "";
        let whitelist = currentString.split(",").map(id => id.trim()).filter(Boolean);

        const isWhitelisted = whitelist.includes(targetId);

        const toggleWhitelist = () => {
            if (isWhitelisted) {
                // Remove ID
                whitelist = whitelist.filter(id => id !== targetId);
            } else {
                // Add ID
                whitelist.push(targetId);
            }

            // Writing to this store automatically saves the Vencord setting immediately
            settings.store.whitelistedIds = whitelist.join(", ");
        };

        // A clean, unbreakable SVG that perfectly mirrors Discord's DND symbol
        const DndIcon = () => (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm5 11H7v-2h10v2z" />
            </svg>
        );

        // Add the button at the bottom of the right-click menu
        children.push(
            <Menu.MenuGroup>
                <Menu.MenuItem
                    id="dnd-whitelist-toggle"
                    label={isWhitelisted ? "Remove from Whitelist" : "Whitelist"}
                    icon={DndIcon}
                    action={toggleWhitelist}
                    color={isWhitelisted ? "danger" : "default"} // Makes the remove button red!
                />
            </Menu.MenuGroup>
        );
    },

    handleMessage(event: any) {
        if (event.optimistic || !event.message || !event.message.author) return;

        const authorId = event.message.author.id;
        const channelId = event.channelId; // Allows whitelisting specific channels/group DMs
        const currentUserId = UserStore.getCurrentUser()?.id;

        if (authorId === currentUserId) return;

        const activeChannelId = SelectedChannelStore.getChannelId();
        const isFocused = WindowStore.isFocused();

        // Don't notify if channel is open
        if (channelId === activeChannelId && isFocused) return;

        const whitelistString = settings.store.whitelistedIds || "";
        const whitelist = whitelistString.split(",").map(id => id.trim()).filter(Boolean);

        // Check if EITHER the sender OR the channel is in the whitelist
        if (!whitelist.includes(authorId) && !whitelist.includes(channelId)) return;

        const PresenceStore = findByProps("getStatus", "getActivities");
        if (!PresenceStore) return;

        const myStatus = PresenceStore.getStatus(currentUserId);

        if (myStatus === "dnd") {
            const authorName = event.message.author.globalName || event.message.author.username;
            const avatarId = event.message.author.avatar;

            // Use BigInt to prevent precision loss on the massive 18-digit Snowflake ID
            const defaultAvatarIndex = Number(BigInt(authorId) % 5n);

            const iconUrl = avatarId
                ? `https://cdn.discordapp.com/avatars/${authorId}/${avatarId}.png`
                : `https://cdn.discordapp.com/embed/avatars/${defaultAvatarIndex}.png`;

            new Notification(`${authorName}`, {
                body: event.message.content,
                icon: iconUrl,
                silent: true
            });

            const AudioPlayerCtor = findByCode("could not play audio") as any;
            if (AudioPlayerCtor) {
                try {
                    const player = new AudioPlayerCtor("message1", null, 0.5, "default");
                    if (typeof player.play === "function") {
                        player.play();
                    }
                } catch (e) {
                    console.error("DNDWhitelist: Failed to play sound.", e);
                }
            }
        }
    }
});

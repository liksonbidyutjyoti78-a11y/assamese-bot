const { default: makeWASocket, useMultiFileAuthState, delay, DisconnectReason } = require("@whiskeysockets/baileys");
const pino = require("pino");
const http = require("http");

http.createServer((req, res) => {
    res.write("Assamese WhatsApp Bot is Running!");
    res.end();
}).listen(process.env.PORT || 3000);

const PHONE_NUMBER = process.env.PHONE_NUMBER || "91

let antilinkGroups = new Set();

async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState("auth_info");

    const sock = makeWASocket({
        auth: state,
        printQRInTerminal: false,
        logger: pino({ level: "silent" }),
        browser: ["Ubuntu", "Chrome", "20.0.04"]
    });

    if (!sock.authState.creds.registered) {
        setTimeout(async () => {
            try {
                let code = await sock.requestPairingCode(PHONE_NUMBER.replace(/[^0-9]/g, ""));
                console.log("\n==========================================");
                console.log("আপোনাৰ WhatsApp Pairing Code:", code);
                console.log("==========================================\n");
            } catch (err) {
                console.log("নম্বৰটো ঠিককৈ চেক কৰক:", err);
            }
        }, 3000);
    }

    sock.ev.on("creds.update", saveCreds);

    sock.ev.on("connection.update", (update) => {
        const { connection, lastDisconnect } = update;
        if (connection === "close") {
            const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
            if (shouldReconnect) startBot();
        } else if (connection === "open") {
            console.log("✅ বটটো সফলভাৱে WhatsApp-ত সংযোগ হৈছে!");
        }
    });

    sock.ev.on("group-participants.update", async (anu) => {
        if (anu.action === "add") {
            for (let num of anu.participants) {
                await sock.sendMessage(anu.id, {
                    text: `নমস্কাৰ @${num.split("@")[0]}! 🙏 আমাৰ গ্ৰুপলৈ আপোনাক স্বাগতম জনাইছোঁ। গ্ৰুপৰ নিয়মবোৰ মানি চলিব।`,
                    mentions: [num]
                });
            }
        }
    });

    sock.ev.on("messages.upsert", async ({ messages }) => {
        const msg = messages[0];
        if (!msg.message || msg.key.fromMe) return;

        const from = msg.key.remoteJid;
        const isGroup = from.endsWith("@g.us");
        const sender = msg.key.participant || from;
        const body = msg.message.conversation || msg.message.extendedTextMessage?.text || "";

        if (!isGroup) return;

        const groupMetadata = await sock.groupMetadata(from);
        const admins = groupMetadata.participants.filter(p => p.admin).map(p => p.id);
        const isAdmin = admins.includes(sender);
        const botNumber = sock.user.id.split(":")[0] + "@s.whatsapp.net";
        const isBotAdmin = admins.includes(botNumber);

        if (antilinkGroups.has(from) && !isAdmin && (body.includes("http://") || body.includes("https://") || body.includes("whatsapp.com"))) {
            if (isBotAdmin) {
                await sock.sendMessage(from, { delete: msg.key });
                await sock.sendMessage(from, { text: `⚠️ @${sender.split("@")[0]}, এই গ্ৰুপত লিংক পঠিওৱা নিষেধ!`, mentions: [sender] });
            }
            return;
        }

        const command = body.trim().split(" ")[0].toLowerCase();

        if (command === ".menu" || command === ".help") {
            const menuText = `🤖 *অসমীয়া গ্ৰুপ মেনেজমেণ্ট বট* 🤖\n\n` +
                `📌 *.tagall* - সকলোকে একেলগে মেনচন কৰিবলৈ\n` +
                `📌 *.kick @user* - গ্ৰুপৰ পৰা উলিয়াই দিবলৈ\n` +
                `📌 *.mute* - গ্ৰুপ বন্ধ কৰিবলৈ (Only Admin)\n` +
                `📌 *.unmute* - গ্ৰুপ সকলোৰে বাবে খুলিবলৈ\n` +
                `📌 *.antilink on* - লিংক পঠিওৱা বন্ধ কৰিবলৈ\n` +
                `📌 *.antilink off* - লিংক পঠিওৱা চালু কৰিবলৈ`;
            await sock.sendMessage(from, { text: menuText });
        }

        if (command === ".tagall" && isAdmin) {
            let mentions = groupMetadata.participants.map(p => p.id);
            let text = "📢 *সকলো সদস্যলৈ জৰুৰী জাননী:*\n\n";
            mentions.forEach(m => { text += `@${m.split("@")[0]} `; });
            await sock.sendMessage(from, { text, mentions });
        }

        if (command === ".kick" && isAdmin && isBotAdmin) {
            const mentioned = msg.message.extendedTextMessage?.contextInfo?.mentionedJid;
            if (mentioned && mentioned.length > 0) {
                await sock.groupParticipantsUpdate(from, mentioned, "remove");
                await sock.sendMessage(from, { text: "✅ সদস্যজনক গ্ৰুপৰ পৰা আঁতৰোৱা হ'ল।" });
            } else {
                await sock.sendMessage(from, { text: "❌ অনুগ্ৰহ কৰি কাৰোবাক টেগ (@) কৰি লিখক। যেনে: .kick @user" });
            }
        }

        if (command === ".mute" && isAdmin && isBotAdmin) {
            await sock.groupSettingUpdate(from, "announcement");
            await sock.sendMessage(from, { text: "🔒 গ্ৰুপটো এতিয়া কেৱল এডমিনৰ বাবে খোলা ৰখা হৈছে।" });
        }

        if (command === ".unmute" && isAdmin && isBotAdmin) {
            await sock.groupSettingUpdate(from, "not_announcement");
            await sock.sendMessage(from, { text: "🔓 গ্ৰুপটো সকলো সদস্যৰ বাবে খুলি দিয়া হৈছে।" });
        }

        if (body.toLowerCase() === ".antilink on" && isAdmin) {
            antilinkGroups.add(from);
            await sock.sendMessage(from, { text: "🛡️ Antilink চালু কৰা হ'ল। এতিয়া কোনেও লিংক দিব নোৱাৰিব।" });
        }

        if (body.toLowerCase() === ".antilink off" && isAdmin) {
            antilinkGroups.delete(from);
            await sock.sendMessage(from, { text: "✅ Antilink বন্ধ কৰা হ'ল।" });
        }
    });
}

startBot();
                                          

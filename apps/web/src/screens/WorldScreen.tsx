import { Online, TopBar } from '../ui/social';
import { ChatRoom } from '../ui/Chat';

/**
 * Dünya sekmesi (2.1.0, sahip kararı 15.12.2026): oyundaki herkesin ortak sohbeti (sunucuda `genel` odası).
 * - Hiç kilitlenmez: alt menü görünür görünmez açıktır (TAB_FEATURE'da yok).
 * - Bildirim yok: sekme rozeti, anlık bildirim ve okunmamış sayacı tutulmaz; isteyen girip okur.
 * - Adın yanında takımı: "Ayşe - Dark Wolves" (sunucu gönderim anında meta.takim yazar; Chat.tsx).
 * - Serbest yazı kuralı takım sohbetiyle aynı (COMM_RULES.freeTextLevel); eşiğin altındaki oyuncu hazır sözlerle konuşur.
 */
export function WorldScreen() {
  return (
    <div className="screen fade-in with-tabs world-screen">
      <TopBar title="Dünya" />
      <Online what="Dünya sohbeti">
        <div className="muted small-note">Oyundaki herkes burada. Nazik ol, kişisel bilgi paylaşma. Uzun bas: şikâyet et ya da sessize al.</div>
        <ChatRoom room="genel" offset={300} placeholder="Dünyaya yaz…" placeholderShort="Mesaj yaz…" emptyText="Dünya sessiz. İlk selamı sen ver!" />
      </Online>
    </div>
  );
}

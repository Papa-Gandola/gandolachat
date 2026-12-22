import { ReactNode } from "react";
import { Image, Pressable, Text, View } from "react-native";

import { FormattedText } from "../../components/FormattedText";
import { ReadBar, ReadStatus } from "../../components/ReadBar";
import { markerPreview } from "../../services/useChats";
import { CosUserLite, Nick, V2Avatar } from "../primitives";
import { V2Theme } from "../theme";

// Сообщение плотной ленты нового интерфейса (макет V2Msg в dense-режиме:
// отступы 12, аватар 28 у первого сообщения автора, пузырь до 82%).
// Чужие — слева с аватаром и строкой «ник · косметика» у первого в
// серии, свои — справа цветом `mine`. Логика та же, что у классического
// Bubble: цитата, картинка, медиа, текст, реакции (children), время и
// индикатор доставки.
interface Props {
  t: V2Theme;
  mine?: boolean;
  /** Первое сообщение серии автора — аватар и имя */
  first?: boolean;
  text?: string;
  ts?: string;
  status?: ReadStatus;
  imageUri?: string | null;
  onPressImage?: () => void;
  media?: ReactNode;
  /** Кружок без подписи — без пузыря */
  bare?: boolean;
  reply?: { author: string; text: string } | null;
  edited?: boolean;
  senderName: string;
  senderAvatar?: string | null;
  senderUser?: CosUserLite | null;
  onPressSender?: () => void;
  mentionNames?: string[];
  highlight?: boolean;
  children?: ReactNode;
}

export function V2Bubble({ t, mine = false, first = true, text, ts, status, imageUri, onPressImage, media, bare = false, reply, edited, senderName, senderAvatar, senderUser, onPressSender, mentionNames, highlight, children }: Props) {
  const ink = mine && !bare ? t.mineInk : t.text;
  const dim = mine && !bare ? t.mineInk + "aa" : t.textMuted;
  const bubbleRadius = t.r.bubble;
  return (
    <View
      style={{
        flexDirection: "row", alignItems: "flex-end", justifyContent: mine ? "flex-end" : "flex-start",
        paddingHorizontal: 12, paddingTop: first ? 6 : 2, paddingBottom: 2,
        ...(highlight ? { backgroundColor: t.accentSoft, borderLeftWidth: 3, borderLeftColor: t.accent, paddingLeft: 9 } : null),
      }}
    >
      {!mine ? (
        <View style={{ width: 28, marginRight: 8, alignSelf: "flex-start", marginTop: first ? 18 : 0 }}>
          {first ? (
            <Pressable onPress={onPressSender} accessibilityRole="button" accessibilityLabel={`Профиль ${senderName}`}>
              <V2Avatar t={t} name={senderName} url={senderAvatar} size={28} />
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <View style={{ maxWidth: "82%", minWidth: 0 }}>
        {first && !mine ? (
          <Pressable onPress={onPressSender} style={{ marginBottom: 3, paddingLeft: 2 }}>
            <Nick t={t} name={senderName} user={senderUser} size={13} withLevel withTitle />
          </Pressable>
        ) : null}
        <View
          style={{
            paddingHorizontal: bare ? 0 : imageUri && !text ? 4 : 12, paddingVertical: bare ? 0 : imageUri && !text ? 4 : 8,
            backgroundColor: bare ? "transparent" : mine ? t.mine : t.bgPanel,
            borderWidth: mine || bare ? 0 : 1, borderColor: t.border,
            borderRadius: bubbleRadius,
            borderTopLeftRadius: !mine && !first ? 6 : bubbleRadius,
            borderTopRightRadius: mine && !first ? 6 : bubbleRadius,
            ...(t.decor && mine && !bare ? { shadowColor: t.mine, shadowOpacity: 0.25, shadowRadius: 10, shadowOffset: { width: 0, height: 0 } } : null),
          }}
        >
          {reply ? (
            <View style={{ borderLeftWidth: 2, borderLeftColor: mine && !bare ? t.mineInk : t.accent, paddingLeft: 8, paddingVertical: 3, marginBottom: 6, borderRadius: t.r.sm, backgroundColor: mine && !bare ? "rgba(0,0,0,0.18)" : t.bgHeader }}>
              <Text numberOfLines={1} style={{ fontFamily: t.uiBold, fontSize: 10.5, fontWeight: "700", color: mine && !bare ? t.mineInk : t.accent }}>{reply.author}</Text>
              <FormattedText text={markerPreview(reply.text) ?? reply.text} numberOfLines={1} noBold staticSpoiler style={{ fontSize: 11.5, fontFamily: t.ui, color: mine && !bare ? t.mineInk + "cc" : t.textDim }} />
            </View>
          ) : null}
          {imageUri ? (
            <Pressable onPress={onPressImage}>
              <Image source={{ uri: imageUri }} style={{ width: 220, height: 220, borderRadius: t.r.md, marginBottom: text ? 6 : 0, backgroundColor: "rgba(255,255,255,0.05)" }} resizeMode="cover" />
            </Pressable>
          ) : null}
          {media}
          {text ? (
            <FormattedText text={text} mentionNames={mentionNames} style={{ fontSize: 13.5, lineHeight: 19.5, fontFamily: t.ui, color: ink }} />
          ) : null}
          {children}
          {ts ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, justifyContent: "flex-end", marginTop: 3, paddingHorizontal: imageUri && !text ? 6 : 0 }}>
              {edited ? <Text style={{ fontFamily: t.monoFont, fontSize: 9.5, color: dim }}>ред.</Text> : null}
              <Text style={{ fontFamily: t.monoFont, fontSize: 9.5, color: dim }}>{ts}</Text>
              {mine && status ? <ReadBar status={status} /> : null}
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
}

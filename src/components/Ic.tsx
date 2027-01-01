// Um só desenho para os símbolos do app: traço fino, no lugar de emojis. A chave é o emoji guardado nos dados.
import { Video, AlertTriangle, Banknote, BarChart3, Bot, Briefcase, Building2, Calculator, Calendar, Camera, Check, CircleCheck, Clock, Coffee, Compass, Copy, CreditCard, Crosshair, Dog, Dumbbell, Factory, FileText, Globe, GraduationCap, Hand, Handshake, HardHat, Hotel, House, Image, Inbox, KeyRound, Landmark, Lightbulb, ListChecks, Lock, Mail, MapPin, Megaphone, MessageCircle, MessageSquare, Mic, Package, Palette, PartyPopper, Phone, Pill, Receipt, Repeat, Rocket, Scale, Scissors, Search, ShieldCheck, ShoppingBag, ShoppingCart, SignalZero, Smartphone, Smile, Star, Stethoscope, Store, Tag, TrendingUp, User, UtensilsCrossed, Wheat, Wrench, Ban, QrCode, MousePointerClick, Zap, BookOpen, Shirt, type LucideIcon } from 'lucide-react';

const M: Record<string, LucideIcon> = {
  '🔎': Search, '✂️': Scissors, '⭐': Star, '🌐': Globe, '🏆': BarChart3, '🛡️': ShieldCheck, '🎥': Video, '💬': MessageCircle, '🪧': QrCode, '👤': User, '🤖': Bot, '🏷️': Tag, '💰': Banknote, '🗣️': MessageSquare, '🤏': Lightbulb, '🤝': Handshake,
  '🎯': Crosshair, '📅': Calendar, '🛒': ShoppingCart, '🎭': Smile, '😊': Smile, '👔': Briefcase, '😄': PartyPopper, '📖': BookOpen, '✅': CircleCheck, '🎙️': Mic, '🎤': Mic, '📲': Smartphone, '📱': Smartphone, '🎨': Palette, '📸': Camera, '📷': Camera,
  '🛍️': ShoppingBag, '🧭': Compass, '💳': CreditCard, '📍': MapPin, '📋': ListChecks, '🚫': Ban, '🙋': Hand, '👋': Hand, '🏢': Building2, '📮': Mail, '✉️': Mail, '⚖️': Scale, '🧮': Calculator, '🏠': House, '🏗️': HardHat, '🩺': Stethoscope, '🎓': GraduationCap,
  '🏨': Hotel, '🍽️': UtensilsCrossed, '🥖': Wheat, '🏋️': Dumbbell, '💇': Scissors, '🔧': Wrench, '🐶': Dog, '💊': Pill, '🏭': Factory, '🎉': PartyPopper, '🏦': Landmark, '🔁': Repeat, '👯': Copy, '📈': TrendingUp, '⚠️': AlertTriangle, '📒': BookOpen,
  '👆': MousePointerClick, '🧾': Receipt, '📦': Package, '☎️': Phone, '📞': Phone, '🔑': KeyRound, '🤫': Lock, '🚀': Rocket, '📩': Inbox, '📨': Inbox, '⚡': Zap, '🏪': Store, '🖼️': Image, '💼': Briefcase, '📡': SignalZero, '💡': Lightbulb, '🙏': Handshake,
  '🕐': Clock, '📣': Megaphone, '🧰': Wrench, '👗': Shirt, '☕': Coffee, '📄': FileText, '✓': Check, '🧠': Lightbulb,
};
export const temDesenho = (e?: string) => !!e && e in M;
export function Ic({ e, s = 22 }: { e?: string; s?: number }) { const I = (e && M[e]) || Search; return <I size={s} strokeWidth={1.9} aria-hidden />; }

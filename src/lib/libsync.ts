/**
 * lipsync.ts
 * Text-driven lip-sync engine untuk Bahasa Indonesia
 * Mengkonversi teks → urutan viseme → sync dengan Web Speech API TTS
 *
 * CARA PAKAI:
 *   import { speakWithLipSync } from '$lib/lipsync';
 *   speakWithLipSync("Halo, apa kabar?");
 */

import { writable, get } from 'svelte/store';

// ─── Public Stores ────────────────────────────────────────────────────────────
/** Viseme aktif saat ini (string nama), dikonsumsi Avatar3D.svelte */
export const currentViseme = writable<string>('viseme_sil');

/** Intensitas viseme (0–1), untuk kontrol seberapa kuat morph target */
export const visemeIntensity = writable<number>(0);

/** True saat TTS sedang berbicara */
export const isSpeaking = writable<boolean>(false);

// ─── Mapping fonem Bahasa Indonesia → Viseme ─────────────────────────────────
// Urutan cek: digraf dulu, baru karakter tunggal
const DIGRAPH_MAP: Record<string, string> = {
	ng: 'viseme_kk', // "ng" → velar nasal
	ny: 'viseme_CH', // "ny" → palatal
	sy: 'viseme_SS', // "sy" → sibilant
	kh: 'viseme_kk' // "kh" → velar fricative
};

const CHAR_MAP: Record<string, string> = {
	// ── VOKAL (paling penting untuk AIUEO) ──────────────────────────────────
	a: 'viseme_aa', // "A" → mulut lebar
	i: 'viseme_I', // "I" → bibir melebar horizontal
	u: 'viseme_U', // "U" → bibir maju/monyong
	e: 'viseme_E', // "E" → setengah terbuka
	o: 'viseme_O', // "O" → bibir bulat

	// ── BILABIAL (bibir-bibir) ───────────────────────────────────────────────
	b: 'viseme_PP', // bilabial plosif bersuara
	p: 'viseme_PP', // bilabial plosif tak bersuara
	m: 'viseme_PP', // bilabial nasal

	// ── LABIODENTAL (bibir-gigi) ─────────────────────────────────────────────
	f: 'viseme_FF',
	v: 'viseme_FF',

	// ── ALVEOLAR (dental/alveolar) ──────────────────────────────────────────
	d: 'viseme_DD',
	t: 'viseme_DD',
	n: 'viseme_nn',
	l: 'viseme_nn',

	// ── VELAR ────────────────────────────────────────────────────────────────
	k: 'viseme_kk',
	g: 'viseme_kk',

	// ── PALATAL / AFFRICATE ──────────────────────────────────────────────────
	c: 'viseme_CH', // "c" bahasa Indonesia = /tʃ/ (mirip "ch")
	j: 'viseme_CH',

	// ── SIBILANT ─────────────────────────────────────────────────────────────
	s: 'viseme_SS',
	z: 'viseme_SS',

	// ── RHOTIC ───────────────────────────────────────────────────────────────
	r: 'viseme_RR',

	// ── GLIDES ───────────────────────────────────────────────────────────────
	y: 'viseme_I', // glide palatal
	w: 'viseme_U', // glide labial

	// ── GLOTTAL ──────────────────────────────────────────────────────────────
	h: 'viseme_SS', // hampir senyap, sedikit bukaan

	// ── SILENCE ──────────────────────────────────────────────────────────────
	' ': 'viseme_sil',
	',': 'viseme_sil',
	'.': 'viseme_sil',
	'!': 'viseme_sil',
	'?': 'viseme_sil',
	';': 'viseme_sil',
	':': 'viseme_sil',
	'-': 'viseme_sil'
};

// Durasi tiap jenis fonem (ms) — vokal lebih panjang dari konsonan
const VISEME_DURATION: Record<string, number> = {
	viseme_sil: 80,
	viseme_aa: 110, // vokal terbuka = lebih lama
	viseme_E: 95,
	viseme_I: 90,
	viseme_O: 105,
	viseme_U: 100,
	viseme_PP: 60, // bilabial = cepat (tutup & buka)
	viseme_FF: 75,
	viseme_DD: 65,
	viseme_nn: 70,
	viseme_kk: 65,
	viseme_CH: 80,
	viseme_SS: 75,
	viseme_RR: 75,
	viseme_TH: 70
};

// Intensitas morph per viseme (seberapa "penuh" animasi)
export const VISEME_INTENSITY: Record<string, number> = {
	viseme_sil: 0.0,
	viseme_aa: 0.9, // "A" paling lebar
	viseme_E: 0.65,
	viseme_I: 0.6,
	viseme_O: 0.75,
	viseme_U: 0.7,
	viseme_PP: 0.85, // bibir menutup rapat
	viseme_FF: 0.55,
	viseme_DD: 0.5,
	viseme_nn: 0.45,
	viseme_kk: 0.45,
	viseme_CH: 0.6,
	viseme_SS: 0.4,
	viseme_RR: 0.55,
	viseme_TH: 0.5
};

// ─── Types ────────────────────────────────────────────────────────────────────
export interface VisemeFrame {
	viseme: string;
	duration: number; // ms
	intensity: number;
	char: string;
}

// ─── Text → Viseme Sequence ───────────────────────────────────────────────────
export function textToVisemes(text: string): VisemeFrame[] {
	const lower = text.toLowerCase();
	const frames: VisemeFrame[] = [];
	let i = 0;

	while (i < lower.length) {
		// Cek digraf dulu
		if (i < lower.length - 1) {
			const dg = lower[i] + lower[i + 1];
			if (DIGRAPH_MAP[dg]) {
				const viseme = DIGRAPH_MAP[dg];
				frames.push({
					viseme,
					duration: VISEME_DURATION[viseme] ?? 70,
					intensity: VISEME_INTENSITY[viseme] ?? 0.5,
					char: dg
				});
				i += 2;
				continue;
			}
		}

		// Karakter tunggal
		const char = lower[i];
		const viseme = CHAR_MAP[char];
		if (viseme) {
			// Gabungkan viseme_sil berturut-turut menjadi satu pause
			if (
				viseme === 'viseme_sil' &&
				frames.length > 0 &&
				frames[frames.length - 1].viseme === 'viseme_sil'
			) {
				frames[frames.length - 1].duration += 40;
			} else {
				frames.push({
					viseme,
					duration: VISEME_DURATION[viseme] ?? 80,
					intensity: VISEME_INTENSITY[viseme] ?? 0.5,
					char
				});
			}
		}
		i++;
	}

	return frames;
}

// ─── Playback Engine ──────────────────────────────────────────────────────────
let playbackTimeout: ReturnType<typeof setTimeout> | null = null;
let utterance: SpeechSynthesisUtterance | null = null;

function cancelPlayback() {
	if (playbackTimeout) {
		clearTimeout(playbackTimeout);
		playbackTimeout = null;
	}
	if (typeof window !== 'undefined' && window.speechSynthesis) {
		window.speechSynthesis.cancel();
	}
	currentViseme.set('viseme_sil');
	visemeIntensity.set(0);
	isSpeaking.set(false);
}

function playVisemeSequence(frames: VisemeFrame[], startDelayMs = 0): void {
	let elapsed = startDelayMs;

	frames.forEach((frame) => {
		// Set viseme aktif
		setTimeout(() => {
			currentViseme.set(frame.viseme);
			visemeIntensity.set(frame.intensity);
		}, elapsed);

		// Fade out di pertengahan durasi (transisi smooth ke viseme berikutnya)
		elapsed += frame.duration;
	});

	// Selesai → silence
	setTimeout(() => {
		currentViseme.set('viseme_sil');
		visemeIntensity.set(0);
		isSpeaking.set(false);
	}, elapsed + 100);
}

/**
 * Berbicara teks dengan lip-sync presisi.
 * @param text     Teks yang akan diucapkan
 * @param lang     Language code TTS (default: 'id-ID')
 * @param rate     Kecepatan bicara TTS (0.8 = agak lambat, 1.0 = normal)
 * @param pitch    Pitch suara (default 1.0)
 */
export function speakWithLipSync(text: string, lang = 'id-ID', rate = 0.9, pitch = 1.0): void {
	if (typeof window === 'undefined') return;

	cancelPlayback();

	const frames = textToVisemes(text);

	// Hitung total durasi sekuens viseme
	// Sesuaikan dengan rate TTS: semakin lambat = lebih lama
	const durationScale = 1.0 / rate;
	const scaledFrames = frames.map((f) => ({
		...f,
		duration: Math.round(f.duration * durationScale)
	}));

	isSpeaking.set(true);

	// Mulai TTS
	utterance = new SpeechSynthesisUtterance(text);
	utterance.lang = lang;
	utterance.rate = rate;
	utterance.pitch = pitch;
	utterance.volume = 1.0;

	// Pilih suara Indonesia jika tersedia
	const voices = window.speechSynthesis.getVoices();
	const idVoice =
		voices.find((v) => v.lang.startsWith('id')) ?? voices.find((v) => v.lang.startsWith('en'));
	if (idVoice) utterance.voice = idVoice;

	utterance.onstart = () => {
		// Mulai viseme sequence bersamaan dengan TTS
		playVisemeSequence(scaledFrames, 0);
	};

	utterance.onend = () => {
		currentViseme.set('viseme_sil');
		visemeIntensity.set(0);
		isSpeaking.set(false);
	};

	utterance.onerror = () => {
		currentViseme.set('viseme_sil');
		visemeIntensity.set(0);
		isSpeaking.set(false);
	};

	// Beberapa browser butuh delay kecil sebelum speak
	setTimeout(() => {
		if (window.speechSynthesis.speaking) {
			window.speechSynthesis.cancel();
		}
		window.speechSynthesis.speak(utterance!);
	}, 50);
}

/** Stop bicara dan reset lip-sync */
export function stopSpeaking(): void {
	cancelPlayback();
}

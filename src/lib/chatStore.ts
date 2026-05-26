import { writable, type Writable } from 'svelte/store';

interface ChatPayload {
	question: string;
	type: 'auth';
	token: string;
}

// State reactive global untuk UI dan Threlte
export const mouthOpenValue: Writable<number> = writable(0);
export const isListening: Writable<boolean> = writable(false);
export const isSpeaking: Writable<boolean> = writable(false);
export const chatResponseText: Writable<string> = writable('');

let socket: WebSocket | null = null;

// Variabel lokal untuk menampung akumulasi potongan teks (chunk) dari backend
let akumulasiTeks = '';

export function connectWebSocket(token: string): void {
	if (
		socket &&
		(socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)
	) {
		return;
	}

	socket = new WebSocket('ws://localhost:8080/ws/chat');

	socket.onopen = () => console.log('⚡ Connected to RAG WebSocket Backend');

	socket.onmessage = async (event: MessageEvent) => {
		if (typeof event.data === 'string') {
			try {
				const data = JSON.parse(event.data);

				// 1. JIKA ADALAH POTONGAN KATA (CHUNK)
				if (data.type === 'chunk' && data.content) {
					// Gabungkan potongan kata baru ke yang lama
					akumulasiTeks += data.content;
					// Tampilkan langsung ke layar secara real-time (efek mengetik)
					chatResponseText.set(akumulasiTeks);
				}

				// 2. JIKA SIGNAL SELESAI (DONE) DARI BACKEND MASUK
				else if (data.type === 'done') {
					console.log('🏁 Streaming selesai. Menghasilkan suara untuk teks utuh.');

					// Cek apakah ada data yang berhasil dikumpulkan
					if (akumulasiTeks.trim() !== '') {
						// Ubah total teks kumpulan tadi menjadi suara suara di Frontend
						prosesTeksKeSuaraFE(akumulasiTeks);
					} else if (data.source_count === 0) {
						// Kasus jika database kosong/tidak ketemu apa-apa
						const pesanError =
							'Maaf bro, saya tidak menemukan informasi tersebut di dalam basis pengetahuan saya.';
						chatResponseText.set(pesanError);
						prosesTeksKeSuaraFE(pesanError);
					}
				}
			} catch (e: unknown) {
				// Jika backend mengirim teks polos tanpa format JSON
				console.log(e);
				chatResponseText.set(event.data);
				prosesTeksKeSuaraFE(event.data);
			}
		}
	};

	socket.onerror = (error: Event) => console.error('❌ WebSocket Error:', error);
	socket.onclose = () => {
		console.log('🔌 Connection closed. Reconnecting...');
		setTimeout(() => connectWebSocket(token), 3000);
	};
}

export function sendQuestion(questionText: string, token: string): void {
	if (!socket || socket.readyState !== WebSocket.OPEN) return;

	// RESET BUBBLE: Bersihkan sisa obrolan lama setiap kali mau bertanya hal baru
	akumulasiTeks = '';
	chatResponseText.set('');

	const payload: ChatPayload = {
		question: questionText,
		type: 'auth',
		token: token
	};
	socket.send(JSON.stringify(payload));
}

/**
 * ENGINE UTAMA FE: Mengubah teks menjadi suara menggunakan SpeechSynthesis Browser
 */
function prosesTeksKeSuaraFE(teks: string): void {
	if (!('speechSynthesis' in window)) {
		alert('Browser kamu tidak mendukung Speech Synthesis!');
		return;
	}

	// Paksa hentikan suara sebelumnya jika agent sedang berbicara kalimat lain
	window.speechSynthesis.cancel();

	const utterance = new SpeechSynthesisUtterance(teks);
	utterance.lang = 'id-ID'; // Set suara logat Bahasa Indonesia resmi
	utterance.rate = 1.0;
	utterance.pitch = 1.0;

	utterance.onstart = () => {
		isSpeaking.set(true);
		animasiMulutBicara();
	};

	utterance.onend = () => {
		isSpeaking.set(false);
		mouthOpenValue.set(0); // Mulut mingkem kembali saat selesai bicara
	};

	utterance.onerror = (err) => {
		console.error('SpeechSynthesis Error:', err);
		isSpeaking.set(false);
		mouthOpenValue.set(0);
	};

	window.speechSynthesis.speak(utterance);
}

/**
 * SIMULASI GERAKAN MULUT (Mouth Morph Target Simulator)
 */
function animasiMulutBicara(): void {
	let sedangBicara = false;

	const unsubscribe = isSpeaking.subscribe((value) => {
		sedangBicara = value;
	});

	function loopGerak(waktu: number) {
		if (!sedangBicara) {
			mouthOpenValue.set(0);
			unsubscribe();
			return;
		}

		const baseWave = Math.sin(waktu * 0.015);
		const randomJitter = Math.random() * 0.3;

		let nilaiMulut = Math.abs(baseWave) * 0.5 + randomJitter;
		nilaiMulut = Math.min(Math.max(nilaiMulut, 0.0), 0.75);

		mouthOpenValue.set(nilaiMulut);

		requestAnimationFrame(loopGerak);
	}

	requestAnimationFrame(loopGerak);
}

<script lang="ts">
	import { onMount } from 'svelte';
	import { Canvas } from '@threlte/core';
	import Character from './Character.svelte'; // <-- Model dipanggil lewat komponen anak ini
	import {
		connectWebSocket,
		sendQuestion,
		isListening,
		isSpeaking,
		chatResponseText
	} from '$lib/chatStore';

	const myToken: string =
		'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VybmFtZSI6ImR3aWFuZ2dhIiwiZXhwIjoxNzc5NzIwNDA5LCJpYXQiOjE3Nzk2OTE2MDl9.nOzQOuPyGF8HQxs4dXgnSwry5-gfbPpkFQSkFSVoAhU';

	let recognition: any = null;
	let currentTranscript: string = '';

	onMount(() => {
		connectWebSocket(myToken);
		const SpeechRecognition =
			(window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
		if (SpeechRecognition) {
			recognition = new SpeechRecognition();
			recognition.lang = 'id-ID';
			recognition.continuous = false;
			recognition.interimResults = false;

			recognition.onstart = () => {
				isListening.set(true);
				currentTranscript = '';
			};

			recognition.onresult = (event: any) => {
				currentTranscript = event.results[0][0].transcript;
			};

			recognition.onend = () => {
				isListening.set(false);
				if (currentTranscript.trim() !== '') {
					console.log('Transcript:', currentTranscript);
					sendQuestion(currentTranscript, myToken);
				}
			};
		}
	});

	function handleMicClick(): void {
		if (!recognition) return;
		if ($isListening) {
			recognition.stop();
		} else {
			recognition.start();
		}
	}
</script>

<main class="viewport">
	<div class="canvas-holder">
		<Canvas>
			<Character />
		</Canvas>
	</div>

	<div class="interface">
		{#if $chatResponseText}
			<div class="speech-bubble">
				<p>{$chatResponseText}</p>
			</div>
		{/if}

		<button
			on:click={handleMicClick}
			class="mic-button"
			class:recording={$isListening}
			disabled={$isSpeaking}
		>
			{#if $isListening}
				🛑 Selesai Bicara
			{:else if $isSpeaking}
				🗣️ Agent Sedang Menjawab...
			{:else}
				🎙️ Tekan & Bicara ke Agent
			{/if}
		</button>
	</div>
</main>

<style>
	:global(body, html) {
		margin: 0;
		padding: 0;
		width: 100%;
		height: 100%;
		overflow: hidden;
		font-family:
			system-ui,
			-apple-system,
			BlinkMacSystemFont,
			sans-serif;
	}
	.viewport {
		position: relative;
		width: 100vw;
		height: 100vh;
		background: #111;
	}
	.canvas-holder {
		width: 100%;
		height: 100%;
		position: absolute;
		top: 0;
		left: 0;
		z-index: 1;
	}
	.interface {
		position: absolute;
		bottom: 40px;
		left: 50%;
		transform: translateX(-50%);
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 20px;
		width: 90%;
		max-width: 450px;
		z-index: 10;
	}
	.speech-bubble {
		background: rgba(255, 255, 255, 0.95);
		color: #1a1a1a;
		padding: 15px 20px;
		border-radius: 20px;
		font-size: 1rem;
		box-shadow: 0 10px 25px rgba(0, 0, 0, 0.3);
		text-align: center;
		width: 100%;
		line-height: 1.4;
	}
	.mic-button {
		padding: 16px 32px;
		border-radius: 40px;
		border: none;
		font-size: 1.1rem;
		font-weight: 700;
		color: white;
		background: #ff3e00;
		cursor: pointer;
		transition: all 0.2s ease;
		box-shadow: 0 4px 15px rgba(255, 62, 0, 0.4);
	}
	.mic-button.recording {
		background: #2ed573;
		box-shadow: 0 4px 20px rgba(46, 213, 115, 0.6);
		animation: pulse 1.5s infinite;
	}
	.mic-button:disabled {
		background: #57606f;
		color: #a4b0be;
		cursor: not-allowed;
		box-shadow: none;
	}
	@keyframes pulse {
		0% {
			transform: scale(1);
		}
		50% {
			transform: scale(1.03);
		}
		100% {
			transform: scale(1);
		}
	}
</style>

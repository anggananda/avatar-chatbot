<script lang="ts">
	import { T, useTask } from '@threlte/core';
	import { useGltf, Grid, ContactShadows } from '@threlte/extras';
	import * as THREE from 'three';
	import { mouthOpenValue } from '$lib/chatStore';

	const gltf = useGltf('/models/avatar.glb');

	// ─── State ──────────────────────────────────────────────────────────────────
	let modelRef: THREE.Group | null = null;
	let initialized = false;

	// Mesh references (berdasarkan analisis GLB aktual)
	let headMesh: THREE.Mesh | null = null;
	let teethMesh: THREE.Mesh | null = null;
	let tongueMesh: THREE.Mesh | null = null;
	let eyeMesh: THREE.Mesh | null = null;
	let eyeAOMesh: THREE.Mesh | null = null;
	let eyelashMesh: THREE.Mesh | null = null;

	// Bone references
	let headBone: THREE.Object3D | null = null;
	let spineBone: THREE.Object3D | null = null;
	let leftArmBone: THREE.Object3D | null = null;
	let rightArmBone: THREE.Object3D | null = null;
	let leftForeArmBone: THREE.Object3D | null = null;
	let rightForeArmBone: THREE.Object3D | null = null;

	// ─── Smooth interpolation state ──────────────────────────────────────────────
	let smoothJawOpen = 0;
	let smoothMouthClose = 0;
	let prevViseme = 'viseme_sil';
	let smoothVisemes: Record<string, number> = {};

	// Idle animation state
	let blinkTimer = 0;
	let nextBlinkTime = 3.0;
	let blinkValue = 0;
	let eyeTargetX = 0;
	let eyeTargetY = 0;
	let eyeMoveTimer = 0;
	let microExpressionTimer = 0;
	let smoothEyeX = 0;
	let smoothEyeY = 0;

	// ─── Viseme map: tiap viseme punya jawOpen & mouth morph target ──────────────
	// Berdasarkan morph targets yang tersedia di GLB: viseme_sil, viseme_PP,
	// viseme_FF, viseme_TH, viseme_DD, viseme_kk, viseme_CH, viseme_SS,
	// viseme_nn, viseme_RR, viseme_aa, viseme_E, viseme_I, viseme_O, viseme_U
	const VISEME_JAW: Record<string, number> = {
		viseme_sil: 0.0,
		viseme_PP: 0.0,
		viseme_FF: 0.05,
		viseme_TH: 0.1,
		viseme_DD: 0.15,
		viseme_kk: 0.2,
		viseme_CH: 0.2,
		viseme_SS: 0.08,
		viseme_nn: 0.1,
		viseme_RR: 0.1,
		viseme_aa: 0.45, // "a" → mulut paling lebar
		viseme_E: 0.3,
		viseme_I: 0.2,
		viseme_O: 0.35,
		viseme_U: 0.2
	};

	// ─── Helper: set morph target pada satu mesh ─────────────────────────────────
	function setMorph(mesh: THREE.Mesh | null, name: string, value: number) {
		if (!mesh?.morphTargetDictionary || !mesh.morphTargetInfluences) return;
		const idx = mesh.morphTargetDictionary[name];
		if (idx !== undefined) {
			mesh.morphTargetInfluences[idx] = Math.max(0, Math.min(1, value));
		}
	}

	function getMorph(mesh: THREE.Mesh | null, name: string): number {
		if (!mesh?.morphTargetDictionary || !mesh.morphTargetInfluences) return 0;
		const idx = mesh.morphTargetDictionary[name];
		return idx !== undefined ? mesh.morphTargetInfluences[idx] : 0;
	}

	// ─── Inisialisasi ─────────────────────────────────────────────────────────────
	function initModel() {
		if (!$gltf || initialized) return;
		modelRef = $gltf.scene;

		$gltf.scene.traverse((child) => {
			const mesh = child as THREE.Mesh;
			if (!mesh.isMesh) return;

			switch (mesh.name) {
				case 'Head_Mesh':
					headMesh = mesh;
					break;
				case 'Teeth_Mesh':
					teethMesh = mesh;
					break;
				case 'Tongue_Mesh':
					tongueMesh = mesh;
					break;
				case 'Eye_Mesh':
					eyeMesh = mesh;
					break;
				case 'EyeAO_Mesh':
					eyeAOMesh = mesh;
					break;
				case 'Eyelash_Mesh':
					eyelashMesh = mesh;
					break;
			}
		});

		// Ambil bone references
		headBone = modelRef.getObjectByName('Head');
		spineBone = modelRef.getObjectByName('Spine1');
		leftArmBone = modelRef.getObjectByName('LeftArm');
		rightArmBone = modelRef.getObjectByName('RightArm');
		leftForeArmBone = modelRef.getObjectByName('LeftForeArm');
		rightForeArmBone = modelRef.getObjectByName('RightForeArm');

		// ─── FIX T-POSE ────────────────────────────────────────────────────────
		// Berdasarkan analisis quaternion GLB:
		// LeftShoulder Z=+92° → lokal Z arm menghadap ke bawah secara global
		// Jadi: LeftArm Z negatif = turunkan tangan kiri
		//       RightArm Z positif = turunkan tangan kanan
		// ── LENGAN ATAS ─────────────────────────────────────────────────────────
		// Bone axis +Y lokal = arah dari bahu ke tangan (terbentang ke samping di T-pose)
		// Nilai dihitung dari quaternion GLB aktual (shoulder Z=+92° / -92°)
		// Target: tangan di samping badan, ~15° ke bawah dari horizontal
		// Formula: rotX=74.8°(1.306rad), rotZ=±40.2°(0.702rad)
		if (leftArmBone) {
			// rotX: turunkan ke depan-bawah | rotZ: turunkan ke bawah samping
			leftArmBone.rotation.set(1.306, 0.0, 0.702, 'XYZ');
		}
		if (rightArmBone) {
			// Simetris: rotZ negatif untuk sisi kanan
			rightArmBone.rotation.set(1.306, 0.0, -0.713, 'XYZ');
		}

		// ── LENGAN BAWAH / SIKUT ──────────────────────────────────────────────
		// ForeArm bone axis = +Y lokal (dari siku ke pergelangan)
		// Bind pose ForeArm sudah lurus, cukup sedikit tekuk ke depan
		// LeftForeArm: rotZ kecil negatif = tekuk siku sedikit ke dalam
		if (leftForeArmBone) {
			leftForeArmBone.rotation.set(0.0, 0.0, -0.12, 'XYZ');
		}
		if (rightForeArmBone) {
			rightForeArmBone.rotation.set(0.0, 0.0, 0.12, 'XYZ');
		}

		// Init smooth viseme state
		const allVisemes = Object.keys(VISEME_JAW);
		allVisemes.forEach((v) => (smoothVisemes[v] = 0));
		smoothVisemes['viseme_sil'] = 1;

		initialized = true;
	}

	// ─── Main loop ────────────────────────────────────────────────────────────────
	useTask((delta: number) => {
		if (!initialized) {
			initModel();
			return;
		}
		if (!modelRef) return;

		const t = performance.now() * 0.001; // detik
		const lerpFactor = 1 - Math.pow(0.01, delta); // frame-rate independent lerp

		// ════════════════════════════════════════════════════════════════════════
		// 1. ANIMASI IDLE: Napas + Kepala + Spine
		// ════════════════════════════════════════════════════════════════════════

		// Napas sangat halus
		const breath = Math.sin(t * 0.8) * 0.0015;
		modelRef.position.y = breath;

		// Spine sway tipis
		if (spineBone) {
			spineBone.rotation.z = THREE.MathUtils.lerp(
				spineBone.rotation.z,
				Math.sin(t * 0.4) * 0.008,
				lerpFactor * 0.3
			);
		}

		// Kepala: gerakan organik multi-frekuensi
		if (headBone) {
			const targetY = Math.cos(t * 0.27) * 0.018 + Math.sin(t * 0.13) * 0.008;
			const targetX = Math.sin(t * 0.19) * 0.012 + Math.cos(t * 0.31) * 0.005 - 0.015;
			headBone.rotation.y = THREE.MathUtils.lerp(headBone.rotation.y, targetY, lerpFactor * 0.4);
			headBone.rotation.x = THREE.MathUtils.lerp(headBone.rotation.x, targetX, lerpFactor * 0.4);
		}

		// Micro sway tangan — TIDAK menimpa pose init, hanya sedikit offset
		// Micro sway sangat tipis, hanya pada rotX agar tidak ganggu pose
		if (leftArmBone && rightArmBone) {
			const armSway = Math.sin(t * 0.8) * 0.003;
			leftArmBone.rotation.x = 1.306 + armSway;
			rightArmBone.rotation.x = 1.306 - armSway;
		}

		// ════════════════════════════════════════════════════════════════════════
		// 2. BLINK ORGANIK
		// ════════════════════════════════════════════════════════════════════════
		blinkTimer += delta;
		if (blinkTimer >= nextBlinkTime) {
			blinkTimer = 0;
			nextBlinkTime = 2.5 + Math.random() * 4.0; // blink tiap 2.5-6.5 detik
			blinkValue = 1.0;
		}
		// Blink curve: tutup cepat (0.07s), buka lambat (0.12s)
		if (blinkValue > 0) {
			blinkValue = Math.max(0, blinkValue - delta * (blinkValue > 0.5 ? 14 : 8));
		}
		const blink = Math.sin(blinkValue * Math.PI) * 0.95;

		setMorph(eyeMesh, 'eyesClosed', blink);
		setMorph(eyeAOMesh, 'eyeBlinkLeft', blink);
		setMorph(eyeAOMesh, 'eyeBlinkRight', blink);
		setMorph(eyelashMesh, 'eyeBlinkLeft', blink);
		setMorph(eyelashMesh, 'eyeBlinkRight', blink);

		// ════════════════════════════════════════════════════════════════════════
		// 3. GERAKAN MATA ORGANIK
		// ════════════════════════════════════════════════════════════════════════
		eyeMoveTimer += delta;
		if (eyeMoveTimer > 1.8 + Math.random() * 2.5) {
			eyeMoveTimer = 0;
			eyeTargetX = (Math.random() - 0.5) * 0.3;
			eyeTargetY = (Math.random() - 0.5) * 0.15;
		}
		smoothEyeX = THREE.MathUtils.lerp(smoothEyeX, eyeTargetX, lerpFactor * 5);
		smoothEyeY = THREE.MathUtils.lerp(smoothEyeY, eyeTargetY, lerpFactor * 5);

		// Eye look left/right/up/down
		const eyeLookRight = Math.max(0, smoothEyeX);
		const eyeLookLeft = Math.max(0, -smoothEyeX);
		const eyeLookUp = Math.max(0, smoothEyeY);
		const eyeLookDown = Math.max(0, -smoothEyeY);

		// Apply ke Eye_Mesh & EyeAO_Mesh
		setMorph(eyeMesh, 'eyeLookInLeft', eyeLookRight * 0.6);
		setMorph(eyeMesh, 'eyeLookOutLeft', eyeLookLeft * 0.6);
		setMorph(eyeMesh, 'eyeLookInRight', eyeLookLeft * 0.6);
		setMorph(eyeMesh, 'eyeLookOutRight', eyeLookRight * 0.6);
		setMorph(eyeMesh, 'eyeLookUpLeft', eyeLookUp * 0.5);
		setMorph(eyeMesh, 'eyeLookUpRight', eyeLookUp * 0.5);
		setMorph(eyeMesh, 'eyeLookDownLeft', eyeLookDown * 0.5);
		setMorph(eyeMesh, 'eyeLookDownRight', eyeLookDown * 0.5);

		// Alis sedikit ikut gerakan mata
		setMorph(eyelashMesh, 'eyeLookInLeft', eyeLookRight * 0.4);
		setMorph(eyelashMesh, 'eyeLookOutLeft', eyeLookLeft * 0.4);
		setMorph(eyelashMesh, 'eyeLookInRight', eyeLookLeft * 0.4);
		setMorph(eyelashMesh, 'eyeLookOutRight', eyeLookRight * 0.4);

		// ════════════════════════════════════════════════════════════════════════
		// 4. MICRO EKSPRESI (agar tidak terlihat "mati")
		// ════════════════════════════════════════════════════════════════════════
		microExpressionTimer += delta;
		if (microExpressionTimer > 8) {
			microExpressionTimer = 0;
			// Sesekali angkat alis sebelah
			const browValue = Math.random() * 0.2;
			const side = Math.random() > 0.5;
			setMorph(headMesh, side ? 'browOuterUpLeft' : 'browOuterUpRight', browValue);
			setMorph(eyeAOMesh, side ? 'browOuterUpLeft' : 'browOuterUpRight', browValue);
			setMorph(eyelashMesh, side ? 'browOuterUpLeft' : 'browOuterUpRight', browValue);
		}
		// Fade alis kembali
		const browCurrent = getMorph(headMesh, 'browOuterUpLeft');
		if (browCurrent > 0.001) {
			const faded = browCurrent - delta * 0.05;
			setMorph(headMesh, 'browOuterUpLeft', faded);
			setMorph(headMesh, 'browOuterUpRight', faded);
			setMorph(eyeAOMesh, 'browOuterUpLeft', faded);
			setMorph(eyeAOMesh, 'browOuterUpRight', faded);
			setMorph(eyelashMesh, 'browOuterUpLeft', faded);
			setMorph(eyelashMesh, 'browOuterUpRight', faded);
		}

		// ════════════════════════════════════════════════════════════════════════
		// 5. LIP-SYNC: SISTEM VISEME PROPORSIONAL + JAW
		// ════════════════════════════════════════════════════════════════════════
		const rawVolume = $mouthOpenValue; // 0..1 dari audio analyzer

		// Tentukan viseme berdasarkan volume (simplified - idealnya dari speech recognition)
		let activeViseme = 'viseme_sil';
		if (rawVolume > 0.05) {
			// Rotasi viseme berdasarkan waktu & volume untuk variasi natural
			const visemeCycle = (t * 3.5) % 1;
			if (rawVolume < 0.2) activeViseme = 'viseme_SS';
			else if (rawVolume < 0.35) activeViseme = visemeCycle < 0.4 ? 'viseme_E' : 'viseme_nn';
			else if (rawVolume < 0.55) activeViseme = visemeCycle < 0.5 ? 'viseme_aa' : 'viseme_O';
			else activeViseme = visemeCycle < 0.6 ? 'viseme_aa' : 'viseme_E';
		}

		// Lerp semua viseme ke 0, aktifkan yang dipilih
		const lerpSpeed = activeViseme === 'viseme_sil' ? lerpFactor * 6 : lerpFactor * 10;
		Object.keys(smoothVisemes).forEach((v) => {
			const target = v === activeViseme ? rawVolume * 0.9 : 0;
			smoothVisemes[v] = THREE.MathUtils.lerp(smoothVisemes[v], target, lerpSpeed);
		});

		// Jaw: buka proporsional ke viseme aktif, dengan limit ketat
		const targetJaw = VISEME_JAW[activeViseme] * rawVolume * 0.85;
		smoothJawOpen = THREE.MathUtils.lerp(smoothJawOpen, targetJaw, lerpFactor * 8);

		// mouthClose: lips tetap kontrol agar tidak terlalu terbuka
		const targetClose = rawVolume < 0.05 ? 0 : (1 - rawVolume) * 0.3;
		smoothMouthClose = THREE.MathUtils.lerp(smoothMouthClose, targetClose, lerpFactor * 6);

		// Apply semua morph lips ke Head_Mesh & Teeth_Mesh & Tongue_Mesh
		Object.entries(smoothVisemes).forEach(([viseme, value]) => {
			setMorph(headMesh, viseme, value);
			setMorph(teethMesh, viseme, value);
			setMorph(tongueMesh, viseme, value);
		});

		// JawOpen = morph berbeda dari viseme
		setMorph(headMesh, 'jawOpen', smoothJawOpen);
		setMorph(teethMesh, 'jawOpen', smoothJawOpen);
		setMorph(tongueMesh, 'jawOpen', smoothJawOpen);

		// mouthClose untuk mengontrol bibir atas tidak terlalu naik
		setMorph(headMesh, 'mouthClose', smoothMouthClose);
		setMorph(headMesh, 'mouthOpen', rawVolume > 0.05 ? 0 : 0); // jangan double-drive
	});
</script>

<!-- Kamera portrait: fokus ke wajah -->
<T.PerspectiveCamera makeDefault position={[0, 1.55, 0.8]} lookAt={[0, 1.48, 0]} fov={80} />

<!-- Lighting natural -->
<T.AmbientLight intensity={1.4} />
<T.DirectionalLight position={[3, 6, 4]} intensity={2.0} castShadow />
<T.DirectionalLight position={[-3, 4, -2]} intensity={0.5} />
<!-- Rimlight dari belakang agar rambut tidak flat -->
<T.DirectionalLight position={[0, 3, -3]} intensity={0.4} color="#b0c4ff" />
<!-- Fill dari bawah untuk softkan shadow dagu -->
<T.PointLight position={[0, 1.2, 1.0]} intensity={0.5} color="#fff5ee" />

<Grid infiniteGrid sectionSize={1} sectionColor="#2a2a2a" cellColor="#111" />

{#if $gltf}
	<T is={$gltf.scene} position={[0, 0, 0]} />
{/if}

<ContactShadows scale={8} blur={2.5} far={2} opacity={0.4} />

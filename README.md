# Nido

Juego 3D de francotirador contra francotirador, en el navegador. Te toca un nido por sorteo, te quedás ahí y tenés que encontrar a los tiradores enemigos antes de que ellos te encuentren a vos.

**Jugar:** https://hexshire.github.io/nido/

Se juega con mouse y teclado.

## Cómo se juega

Si es tu primera vez, empezá por la **Escuela de tiro** (botón en el menú): una misión guiada, sin enemigos, con placas de acero a 300, 600 y 900 m. Te enseña la mira, el telémetro, el foco, la caída de la bala y a leer el viento con el Kestrel, los banderines y el espejismo. Si errás, te dice cuántos clics corregir.

1. Elegís terreno (desierto, selva o ciudad en ruinas), hora, dificultad y cuántos tiradores enemigos.
2. En la armería armás el rifle: plataforma, largo de cañón, munición, culata, apoyo, freno o supresor, mira, riel, killflash, telémetro y camuflaje. Cada pieza cambia la balística, el peso, el retroceso y cuánto te delata.
3. El nido no se elige: te toca uno por sorteo, y a los tiradores enemigos también. Quedan repartidos al azar en cualquier dirección, siempre a una distancia que tu rifle alcanza. El mapa te muestra dónde caíste, cuánto se ve alrededor, cuánta cobertura tenés y si quedás recortado contra el cielo.
4. Buscás a los tiradores con los binoculares y marcás cada uno con **T**. Quedan numerados, con su distancia y una flecha que te lleva de vuelta, así el primer disparo no te obliga a buscar de nuevo al resto.
5. Una vez instalado girás los 360°, pero te podés reacomodar solo unos 3 metros. Moverte, disparar sin supresor o que brille tu mira ayuda a que te encuentren.

## Equipos y radio

Se juega 1 contra 1, 2 contra 2 o 3 contra 3. Tus compañeros son tiradores con IA en sus propios nidos.

- Por radio sabés siempre dónde está cada compañero (distancia y rumbo).
- Cuando un compañero ve a un enemigo te canta rumbo y distancia desde tu posición, y queda marcado en celeste.
- Cada equipo habla en su frecuencia. La tuya la conocés; la del enemigo hay que encontrarla barriendo el dial y mirando la barra de señal.
- Si interceptás al enemigo te enterás de cuándo te vieron, desde qué rumbo y cuándo van a tirar. Pero la radio escucha una sola frecuencia a la vez: mientras tanto no oís a los tuyos.

## Balística

La bala se simula paso a paso con datos reales:

- Arrastre con la tabla G7 y el coeficiente balístico de cada bala.
- Densidad del aire según temperatura, presión, humedad y altura.
- Viento que cambia por zonas, con ráfagas y con la altura. El Kestrel solo mide el viento en tu nido: lejos lo leés con los banderines y el espejismo.
- Coriolis y efecto Eötvös según la latitud y el rumbo del tiro.
- Deriva giroscópica (fórmula de Litz) y estabilidad de Miller según el paso de estría.
- Zona transónica: pasando Mach 1 la bala se vuelve menos predecible.
- Curvatura de la Tierra: el mundo está curvado y la gravedad apunta al centro. Al apuntar directo al blanco el efecto casi se cancela.
- Foco (paralaje) y espejismo en la mira, retículas FFP y SFP en mil y MOA, torretas con recorrido real y rieles inclinados.

En dificultad asistida tenés una calculadora balística. En realista, una tarjeta de datos y el resto lo calculás vos.

## Controles

| Tecla | Acción |
| --- | --- |
| Mouse, clic izquierdo | Apuntar y disparar |
| Clic derecho o Z | Mira telescópica |
| Rueda | Aumento |
| Shift | Contener la respiración |
| ↑ ↓ / Re Pág, Av Pág | Torreta de elevación |
| ← → | Torreta de deriva |
| X | Torretas a cero |
| Q / E | Foco |
| L | Telémetro láser |
| B | Binoculares |
| T | Marcar un blanco (otra vez sobre la marca: la borra) |
| F / G | Radio: bajar o subir la frecuencia |
| V | Radio: volver a tu equipo o saltar a la frecuencia enemiga encontrada |
| 1 a 9 | Ir a un blanco marcado |
| Tab | Calculadora o tarjeta de datos |
| W A S D | Reacomodarte en el nido |
| C | Acostado o sentado |
| R | Recargar |
| M | Sonido |
| Espacio | Seguir (en el tutorial) |
| Esc | Pausa |

## Correrlo en tu compu

Es HTML y JavaScript sin compilar. Three.js se carga desde jsDelivr.

```bash
python3 -m http.server 8000
```

Después abrí http://localhost:8000.

## Licencia

MIT para el código. Las texturas de `assets/tex` son de [Poly Haven](https://polyhaven.com) (CC0).

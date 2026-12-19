# MIA, capa de control (prueba de concepto)

Demo web de una capa de control para agentes de IA. Por la capa pasa todo lo que hace el agente: antes de actuar se comprueba el alcance (C1), mientras actúa solo puede usar las acciones que la política permite, al terminar un verificador recalcula el resultado (C2), una persona aprueba y todo queda en un registro con cadena de hashes (C3 y C4).

El agente, los datos y las respuestas del interlocutor son simulados. Esta demo sirve para enseñar el diseño de la capa y no valida la tesis.

MIA es un nombre de ejemplo y se puede cambiar.

## Qué hay

- `index.html`, `style.css`, `app.js`: la interfaz. Modo tarea, modo guion con vista de trazas y reproducción paso a paso, editor de política y panel del registro.
- `engine.js`: el motor (política, pasarela, verificador, aprobación, registro). No tiene dependencias y se puede usar desde Node.
- `test.js`: pruebas del motor.

## Cómo probarla en el ordenador

La forma más simple es abrir `index.html` con el navegador (doble clic). Si prefieres un servidor local:

    python3 -m http.server 8000

y abrir http://localhost:8000.

Para ejecutar las pruebas hace falta Node.js:

    node test.js

## Verificar un registro con el prototipo en Python

El registro que descarga la web (botón Descargar JSONL o Copiar JSONL) tiene el mismo formato que el del prototipo en Python (`capa_control_proto`). Se puede comprobar así:

    cd capa_control_proto
    python3 -c "import registro; print(registro.verificar_cadena('ruta/al/registro.jsonl'))"

## Publicarla

Es una web estática, sin servidor. Se puede alojar en GitHub Pages o en Cloudflare Pages conectando este repositorio, y después apuntar un subdominio con un registro CNAME en el panel de DNS del dominio.

## Límites

- La capa solo controla lo que pasa por ella.
- Sin un ancla externa, la cadena de hashes no detecta que quiten líneas del final y recalculen todo. La demo lo muestra con los botones del registro.
- Los datos son de muestra.

## Antes de subir cambios a Git

Este repositorio solo debe llevar el código de la demo. Los documentos de la tesis, los borradores y las conversaciones no van aquí. Si un día se conecta una herramienta de otra persona, hay que dejar su autoría clara y pedir permiso antes de incluir nada suyo.

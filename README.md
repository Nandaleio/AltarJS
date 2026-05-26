# altar.js

A zero-dependency web component for interactive media viewing with pinned comments. Supports images, video, and audio with pan/zoom/rotate navigation and time-synced annotation pins.

## Installation

Drop `altar.js` into your project and include it as a script:

```html
<script defer src="altar.js"></script>
```

No build step or npm install required.

## Usage

```html
<altar-element src="photo.jpg" style="width: 100%; height: 500px;"></altar-element>
```

The element fills its container (`display: block; width: 100%; height: 100%`), so size it via CSS on the host element.

## Supported media types

| Type   | Formats                              |
|--------|--------------------------------------|
| Image  | jpg, png, gif, webp, svg, avif       |
| Video  | mp4, webm, mov, ogv                  |
| Audio  | mp3, wav, ogg, flac, m4a             |

The MIME type is resolved via a HEAD request, falling back to the file extension. Unknown types are attempted as images.

## Attributes

| Attribute        | Type    | Description |
|------------------|---------|-------------|
| `src`            | string  | URL of the media to display |
| `background`     | string  | CSS color for the canvas background (default transparent/black) |
| `comments`       | JSON    | Array of comment objects to render as pins (see below) |
| `view`           | JSON    | Navigate to a specific position/time (see below) |
| `hide-comments`  | boolean | Presence hides all pins |

## JavaScript property

```js
element.src = file; // accepts File or Blob — no server upload needed
element.src = 'https://example.com/video.mp4'; // or a URL string
```

Setting `.src` to a `File` or `Blob` creates an object URL internally and cleans it up automatically on change or disconnect.

## Comments (pins)

Pass a JSON array to the `comments` attribute. Each object supports:

| Field      | Type   | Description |
|------------|--------|-------------|
| `id`       | string | Unique identifier |
| `x`        | number | Horizontal position as a fraction of media width (0–1) |
| `y`        | number | Vertical position as a fraction of media height (0–1) |
| `t`        | number | Timestamp in seconds (video/audio) — pin fades in/out around this time |
| `duration` | number | Seconds the pin stays visible around `t` (default: 2) |
| `text`     | string | Label or description (used by your own UI, not rendered internally) |

```js
element.setAttribute('comments', JSON.stringify([
  { id: 'intro', x: 0.5, y: 0.5, text: 'Center frame' },
  { id: 'moment', x: 0.2, y: 0.8, t: 12.5, duration: 3, text: 'Key moment' },
]));
```

For audio, pins with a `t` value and no `x` are placed along the timeline (horizontal axis).

## View navigation

Set the `view` attribute to pan/zoom/seek programmatically:

```js
element.setAttribute('view', JSON.stringify({
  x: 0.3,    // horizontal focal point (0–1), default 0.5
  y: 0.7,    // vertical focal point (0–1), default 0.5
  t: 12.5,   // seek media to this time (seconds)
  scale: 2,  // zoom level, default 1
  rot: 0,    // rotation in radians, default 0
}));
```

All fields are optional. The view is applied as soon as media metadata is available, so it can be set before the media loads.

## Custom pin template

Provide a slotted element named `pin` to replace the default red dot:

```html
<altar-element src="image.jpg">
  <div slot="pin" class="my-pin"></div>
</altar-element>
```

The template element is cloned for each comment. Pins automatically counter-scale so they stay the same visual size regardless of zoom level (`--altar-inv-scale` CSS custom property is set on the pins layer).

## Events

### `pin-click`

Fires when a pin is clicked. The `detail` is the original comment object.

```js
element.addEventListener('pin-click', e => {
  console.log(e.detail.id, e.detail.t);
});
```

## Keyboard

| Key     | Action              |
|---------|---------------------|
| `Space` | Play / Pause media  |

The element must be focused (it has `tabIndex = 0`). Clicking the canvas focuses it automatically.

## Mouse / touch

| Gesture                         | Action  |
|---------------------------------|---------|
| Drag                            | Pan     |
| Scroll wheel                    | Zoom    |
| Shift + drag / right-click drag | Rotate  |

## Full example

```html
<altar-element id="viewer" src="clip.mp4" style="width:100%;height:400px;">
  <div slot="pin" style="
    width:12px; height:12px;
    background:#3b82f6; border:2px solid white;
    border-radius:50%; box-shadow:0 2px 6px rgba(0,0,0,0.5);
    cursor:pointer;
  "></div>
</altar-element>

<script>
  const viewer = document.getElementById('viewer');

  viewer.setAttribute('comments', JSON.stringify([
    { id: 'a', x: 0.5, y: 0.5, t: 2, duration: 2, text: 'Center at 2s' },
    { id: 'b', x: 0.8, y: 0.2, t: 5, duration: 2, text: 'Top-right at 5s' },
  ]));

  viewer.addEventListener('pin-click', e => {
    viewer.setAttribute('view', JSON.stringify({ x: e.detail.x, y: e.detail.y, t: e.detail.t }));
  });
</script>
```

## Browser support

Requires Custom Elements v1, Shadow DOM v1, Canvas 2D, `ResizeObserver`, and `requestAnimationFrame` — all available in modern browsers.

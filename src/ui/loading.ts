// Simple loading screen with real staged progress.
export class LoadingScreen {
  private root: HTMLDivElement;
  private bar: HTMLDivElement;
  private label: HTMLDivElement;

  constructor() {
    const root = document.createElement('div');
    root.style.cssText =
      'position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;' +
      'justify-content:center;background:#0b1018;color:#eaf2ff;z-index:100;' +
      "font-family:'Segoe UI',system-ui,sans-serif;gap:18px;";
    root.innerHTML = `
      <div style="font-size:28px;letter-spacing:2px;font-weight:700;">ARCADE CITY</div>
      <div style="width:min(420px,70vw);height:8px;background:#1c2634;border-radius:4px;overflow:hidden;">
        <div style="height:100%;width:0%;background:linear-gradient(90deg,#4db8ff,#ff7043);transition:width 200ms ease;"></div>
      </div>
      <div style="font-size:14px;opacity:0.7;">Preparing city…</div>
    `;
    document.body.appendChild(root);
    this.root = root;
    this.bar = root.querySelector('div > div') as HTMLDivElement;
    this.label = root.querySelector('div:last-child') as HTMLDivElement;
  }

  set(progress: number, label?: string): void {
    this.bar.style.width = `${Math.round(progress * 100)}%`;
    if (label) this.label.textContent = label;
  }

  hide(): void {
    this.root.style.transition = 'opacity 300ms ease';
    this.root.style.opacity = '0';
    setTimeout(() => this.root.remove(), 320);
  }
}
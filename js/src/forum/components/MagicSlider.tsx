import app from 'flarum/forum/app';
import Component, { ComponentAttrs } from 'flarum/common/Component';

type Slide = { id?: string; image: string; imageLight?: string; imageDark?: string; link?: string; newTab?: boolean };

/** Flarum 2 keeps the active scheme in <html data-theme>: light, dark, light-hc, dark-hc (or auto before boot). */
function isDarkTheme(): boolean {
  const theme = document.documentElement.getAttribute('data-theme') || '';

  if (theme.startsWith('dark')) return true;
  if (theme.startsWith('light')) return false;

  return !!window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

/** The slide's picture for the current theme, falling back to the main image. */
function slideImage(s: Slide, dark: boolean): string {
  return (dark ? s.imageDark : s.imageLight) || s.image;
}

interface MagicSliderAttrs extends ComponentAttrs {
  slides: Slide[];
  heightDesktop: number;
  heightMobile: number;
  paddingDesktop: number;
  paddingMobile: number;
  radiusDesktop: number;
  radiusMobile: number;
  autoplayMs: number;
  fitToLayout?: boolean;
}

export default class MagicSlider extends Component<MagicSliderAttrs> {
  private index = 0;
  private interval?: number;
  private touchStartX: number | null = null;
  private isMobile = typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(max-width: 768px)').matches;
  private mq?: MediaQueryList;
  private mqHandler?: (e: MediaQueryListEvent) => void;
  private dark = isDarkTheme();
  private themeObserver?: MutationObserver;

  oncreate(vnode: any) {
    // The theme can change without a reload (theme switcher, system
    // preference in "auto" mode): swap the pictures along with it.
    this.themeObserver = new MutationObserver(() => {
      const dark = isDarkTheme();

      if (dark !== this.dark) {
        this.dark = dark;
        m.redraw();
      }
    });
    this.themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    const ms = Number(vnode.attrs.autoplayMs || 0);

    if (vnode.attrs.slides.length > 1 && ms > 0) {
      this.interval = window.setInterval(() => {
        this.next(vnode.attrs.slides.length);
        m.redraw();
      }, ms);
    }

    if (window.matchMedia) {
      this.mq = window.matchMedia('(max-width: 768px)');
      this.mqHandler = () => {
        this.isMobile = !!this.mq?.matches;
        m.redraw();
      };

      this.mq.addEventListener ? this.mq.addEventListener('change', this.mqHandler) : this.mq.addListener(this.mqHandler);
    }
  }

  onremove() {
    this.themeObserver?.disconnect();
    this.themeObserver = undefined;

    if (this.interval) {
      window.clearInterval(this.interval);
      this.interval = undefined;
    }

    if (this.mq && this.mqHandler) {
      this.mq.removeEventListener ? this.mq.removeEventListener('change', this.mqHandler) : this.mq.removeListener(this.mqHandler);

      this.mqHandler = undefined;
    }
  }

  private next(len: number) {
    this.index = (this.index + 1) % len;
  }

  private prev(len: number) {
    this.index = (this.index - 1 + len) % len;
  }

  private onPointerDown(e: PointerEvent) {
    this.touchStartX = e.clientX ?? 0;
  }

  private onPointerUp(e: PointerEvent, len: number) {
    if (this.touchStartX === null) return;

    const dx = (e.clientX ?? 0) - this.touchStartX;
    this.touchStartX = null;

    if (Math.abs(dx) > 40) {
      dx < 0 ? this.next(len) : this.prev(len);
      m.redraw();
    }
  }

  private slideLinkLabel(i: number, total: number, hasLink: boolean) {
    return hasLink ? `Open slide ${i + 1} of ${total}` : `Slide ${i + 1} of ${total}`;
  }

  /**
   * Best-effort, fire-and-forget — never blocks or delays the actual
   * navigation the visitor just triggered by clicking the slide, and never
   * surfaces an error if it fails (there's no UI here to show one in, and a
   * missed click count isn't worth interrupting anything over).
   */
  private recordClick(id: string) {
    if (!id) return;

    app
      .request({
        method: 'POST',
        url: `${app.forum.attribute('apiUrl')}/forumaker/magicslider/click`,
        body: { id },
        background: true,
      })
      .catch(() => {});
  }

  private slideButtonLabel(i: number, active: boolean) {
    return active ? `Current slide ${i + 1}` : `Go to slide ${i + 1}`;
  }

  private viewInner(vnode: any) {
    const { slides, heightDesktop, heightMobile, paddingDesktop, paddingMobile, radiusDesktop, radiusMobile } = vnode.attrs;

    if (!slides.length) return null;

    if (this.index >= slides.length) {
      this.index = 0;
    }

    const offsetPct = -(this.index * 100);
    const pad = this.isMobile ? paddingMobile : paddingDesktop;
    const rad = this.isMobile ? radiusMobile : radiusDesktop;

    return (
      <div className="MagicSlider-wrap" style={{ padding: `${pad}px` }}>
        <div
          className="MagicSlider"
          style={{
            borderRadius: `${rad}px`,
            ['--ms-h-desktop' as any]: `${heightDesktop}px`,
            ['--ms-h-mobile' as any]: `${heightMobile}px`,
          }}
          onpointerdown={(e: any) => this.onPointerDown(e)}
          onpointerup={(e: any) => this.onPointerUp(e, slides.length)}
          aria-label="Homepage slider"
        >
          <div className="MagicSlider-track" style={{ transform: `translateX(${offsetPct}%)` }}>
            {slides.map((s: Slide, i: number) => {
              const isFirst = i === 0;
              const label = this.slideLinkLabel(i, slides.length, !!s.link);

              const image = (
                <img
                  className="MagicSlide-image"
                  src={slideImage(s, this.dark)}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  fetchpriority={isFirst ? 'high' : 'low'}
                  // Every slide loads up front (the rest at low priority): lazy slides sit off-screen in the track, so the
                  // browser only fetched them on switching, and the banner showed up blank for a moment.
                  loading="eager"
                  // The first banner is decoded together with the page (it is preloaded in the HTML), so it never
                  // shows up a beat after everything else; the rest decode in the background.
                  decoding={isFirst ? 'sync' : 'async'}
                />
              );

              if (s.link) {
                return (
                  <a
                    key={i}
                    className="MagicSlide"
                    href={s.link}
                    target={s.newTab ? '_blank' : '_self'}
                    rel={s.newTab ? 'noopener noreferrer' : undefined}
                    aria-label={label}
                    onclick={() => s.id && this.recordClick(s.id)}
                  >
                    {image}
                  </a>
                );
              }

              return (
                <div key={i} className="MagicSlide" aria-label={label}>
                  {image}
                </div>
              );
            })}
          </div>

          {slides.length > 1 && (
            <>
              <button
                type="button"
                className="MagicSlider-btn prev"
                aria-label="Previous slide"
                onclick={() => {
                  this.prev(slides.length);
                  m.redraw();
                }}
              >
                <span className="MagicSlider-btnVisual">
                  <i className="fas fa-chevron-left" />
                </span>
              </button>

              <button
                type="button"
                className="MagicSlider-btn next"
                aria-label="Next slide"
                onclick={() => {
                  this.next(slides.length);
                  m.redraw();
                }}
              >
                <span className="MagicSlider-btnVisual">
                  <i className="fas fa-chevron-right" />
                </span>
              </button>

              <div className="MagicSlider-dots" aria-label="Slider pagination">
                {slides.map((_: unknown, i: number) => {
                  const isActive = this.index === i;

                  return (
                    <button
                      key={i}
                      type="button"
                      className={'dot' + (isActive ? ' is-active' : '')}
                      aria-label={this.slideButtonLabel(i, isActive)}
                      aria-current={isActive ? 'true' : 'false'}
                      onclick={() => {
                        this.index = i;
                        m.redraw();
                      }}
                    >
                      <span className="dotInner" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  view(vnode: any) {
    const { fitToLayout } = vnode.attrs;

    if (fitToLayout) {
      return (
        <div className="MagicSlider-outer">
          <div className="container">
            <div className="sideNavOffset">{this.viewInner(vnode)}</div>
          </div>
        </div>
      );
    }

    return this.viewInner(vnode);
  }
}

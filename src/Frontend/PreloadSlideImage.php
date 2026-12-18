<?php

namespace forumaker\MagicSlider\Frontend;

use Flarum\Frontend\Document;
use Flarum\Http\RequestUtil;
use Flarum\Settings\SettingsRepositoryInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Log\LoggerInterface;

/**
 * Preloads the first slide's image, but only on routes IndexPage (and thus
 * the slider, which overrides WelcomeHero) can actually render on —
 * otherwise the browser preloads an image nothing on the page uses, which
 * Chrome flags as a wasted preload a few seconds after load.
 *
 * 'default' and 'index' are both the all-discussions listing (root '/'
 * resolves to whichever named route the admin's "default route" setting
 * points at, normally 'index' itself, hence both); 'tag' only when the
 * "hide on tag pages" setting isn't itself hiding the slider there anyway.
 */
class PreloadSlideImage
{
    public function __construct(
        protected SettingsRepositoryInterface $settings,
        protected LoggerInterface $logger
    ) {
    }

    public function __invoke(Document $document, ServerRequestInterface $request): void
    {
        $sliderRoutes = ['default', 'index'];
        if (!(bool) $this->settings->get('forumaker-magicslider.hide_on_tag_pages', false)) {
            $sliderRoutes[] = 'tag';
        }

        if (!in_array($request->getAttribute('routeName'), $sliderRoutes, true)) {
            return;
        }

        $raw = $this->settings->get('forumaker-magicslider.slides', '[]');

        try {
            $slides = json_decode($raw, true, 512, JSON_THROW_ON_ERROR);
        } catch (\Throwable $e) {
            $this->logger->warning('[forumaker-magicslider] Failed to parse slides JSON: ' . $e->getMessage());
            return;
        }

        if (!is_array($slides)) {
            return;
        }

        foreach ($slides as $slide) {
            if (!is_array($slide) || trim((string) ($slide['image'] ?? '')) === '') {
                continue;
            }

            $this->preloadFirstSlide($document, $slide, $this->colorScheme($request));

            return;
        }
    }

    /**
     * Preloads the picture the visitor will actually see: the light or dark
     * version of the slide when it has one. If the theme is only decided in
     * the browser ("auto"), both versions are preloaded, each limited by a
     * media query to the system theme it belongs to, so only one is fetched.
     */
    protected function preloadFirstSlide(Document $document, array $slide, ?string $scheme): void
    {
        $main = trim((string) $slide['image']);
        $light = trim((string) ($slide['imageLight'] ?? '')) ?: $main;
        $dark = trim((string) ($slide['imageDark'] ?? '')) ?: $main;

        if ($scheme !== null) {
            $this->preload($document, str_starts_with($scheme, 'dark') ? $dark : $light);
            return;
        }

        if ($light === $dark) {
            $this->preload($document, $light);
            return;
        }

        $this->preload($document, $light, '(prefers-color-scheme: light)');
        $this->preload($document, $dark, '(prefers-color-scheme: dark)');
    }

    protected function preload(Document $document, string $href, ?string $media = null): void
    {
        $preload = [
            'href' => $href,
            'as' => 'image',
            'fetchpriority' => 'high',
        ];

        if ($media !== null) {
            $preload['media'] = $media;
        }

        $document->preloads[] = $preload;
    }

    /**
     * The scheme Flarum itself puts on <html data-theme> for this request
     * (see FrontendServiceProvider): the forum's fixed scheme, or with
     * "auto" the user's own choice. null when only the browser can tell.
     */
    protected function colorScheme(ServerRequestInterface $request): ?string
    {
        $scheme = $this->settings->get('color_scheme');

        if ($scheme === 'auto') {
            $scheme = RequestUtil::getActor($request)->getPreference('colorScheme');
        }

        return is_string($scheme) && (str_starts_with($scheme, 'light') || str_starts_with($scheme, 'dark')) ? $scheme : null;
    }
}

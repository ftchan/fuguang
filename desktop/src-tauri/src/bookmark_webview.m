#import <WebKit/WebKit.h>

// A detached WKWebView, without Tauri scripts, IPC, persistent cookies or a
// remote base URL. Only scripts embedded in the already checked HTML can run.
typedef void (*PreviewReply)(void *, const char *);
@interface YujiPreview : NSObject <WKNavigationDelegate>
@property(nonatomic, strong) WKWebView *view;
@property(nonatomic, copy) void (^reply)(NSString *);
@property(nonatomic) BOOL started;
@end

@implementation YujiPreview
- (void)finish:(NSString *)html {
    if (!self.reply) return;
    void (^send)(NSString *) = self.reply;
    self.reply = nil;
    self.view.navigationDelegate = nil;
    [self.view stopLoading];
    self.view = nil;
    send(html);
}

- (void)webView:(WKWebView *)webView decidePolicyForNavigationAction:(WKNavigationAction *)action
        decisionHandler:(void (^)(WKNavigationActionPolicy))decisionHandler {
    BOOL initial = !self.started && action.targetFrame.isMainFrame &&
        [action.request.URL.absoluteString isEqualToString:@"about:blank"];
    self.started = YES;
    decisionHandler(initial ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
}

- (void)webView:(WKWebView *)webView didFinishNavigation:(WKNavigation *)navigation {
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 900 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
        // Isolated JS world: page code cannot replace the DOM accessors used here.
        NSString *script = @"(() => {const d=document.documentElement.cloneNode(true);"
            "d.querySelectorAll('script,style,iframe,svg,noscript,template,link').forEach(e=>e.remove());"
            "const s=d.outerHTML;return s.length<=524288?s:''})()";
        [self.view evaluateJavaScript:script inFrame:nil inContentWorld:WKContentWorld.defaultClientWorld
            completionHandler:^(id value, NSError *error) {
                [self finish:!error && [value isKindOfClass:NSString.class] ? value : nil];
            }];
    });
}

- (void)start:(NSString *)html {
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 4 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        [self finish:nil];
    });
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    config.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
    config.preferences.javaScriptCanOpenWindowsAutomatically = NO;
    config.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeAll;
    self.view = [[WKWebView alloc] initWithFrame:NSMakeRect(0, 0, 1024, 768) configuration:config];
    self.view.navigationDelegate = self;
    NSString *prefix = @"<!doctype html><meta http-equiv=\"Content-Security-Policy\" "
        "content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; "
        "base-uri 'none'; form-action 'none'; frame-src 'none'; worker-src 'none'; connect-src 'none'\">"
        "<meta http-equiv=\"x-dns-prefetch-control\" content=\"off\">";
    [self.view loadHTMLString:[prefix stringByAppendingString:html] baseURL:nil];
}
@end

void yuji_render_preview(const unsigned char *bytes, size_t length, void *context, PreviewReply callback) {
    @autoreleasepool {
        NSString *html = [[NSString alloc] initWithBytes:bytes length:length encoding:NSUTF8StringEncoding];
        dispatch_async(dispatch_get_main_queue(), ^{
            YujiPreview *preview = [YujiPreview new];
            preview.reply = ^(NSString *result) { callback(context, result.UTF8String); };
            [preview start:html];
        });
    }
}

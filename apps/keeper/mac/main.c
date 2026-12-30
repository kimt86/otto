// OTTO 터미널 — 맥의 허락(문서·데스크탑·다운로드…)이 붙는 신분. 지킴이와 그 세션의 「책임 프로세스」가 된다.
// 이 파일이 바뀌면 앱을 다시 만들어 깔아야 하므로 되도록 고치지 않는다. 왜 이런 꼴인지는 apps/keeper/README.md 「맥의 허락」.
//
//   otto-terminal node <libnode|-> <node> <인자…>   지킴이를 띄운다. libnode 가 있으면 이 프로세스가 곧 node 가 되고(신분은 이 앱),
//                                                   「-」 면 node 를 자식으로 두고 끝날 때까지 기다린다
//   otto-terminal check <libnode>                   불러올 수 있으면 0
//   otto-terminal who <pid>                         그 프로세스의 책임 프로세스: 「부모pid 책임pid 책임경로」
//   otto-terminal access                            허락 상태. 묻는 창은 뜨지 않는다
#include <CoreFoundation/CoreFoundation.h>
#include <dlfcn.h>
#include <errno.h>
#include <libproc.h>
#include <mach-o/dyld.h>
#include <signal.h>
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>

#define MARK "OTTO_TERMINAL_SELF"
extern char **environ;

typedef pid_t (*who_fn)(pid_t);
typedef int (*disclaim_fn)(posix_spawnattr_t *, int);
typedef int (*start_fn)(int, char **);
typedef int (*preflight_fn)(CFTypeRef, CFTypeRef);

static pid_t responsible(pid_t p) {
  who_fn f = (who_fn)dlsym(RTLD_DEFAULT, "responsibility_get_pid_responsible_for_pid");
  return f ? f(p) : -1;
}

/** 누가 띄웠든 스스로 책임 프로세스가 된다: 같은 번호로 자신을 다시 실행하며 부른 쪽의 책임에서 벗어난다 */
static void own(char **argv) {
  if (getenv(MARK) || responsible(getpid()) == getpid()) {
    unsetenv(MARK);
    return;
  }
  disclaim_fn off = (disclaim_fn)dlsym(RTLD_DEFAULT, "responsibility_spawnattrs_setdisclaim");
  char self[4096];
  uint32_t n = sizeof self;
  if (!off || _NSGetExecutablePath(self, &n)) return;
  posix_spawnattr_t a;
  posix_spawnattr_init(&a);
  posix_spawnattr_setflags(&a, POSIX_SPAWN_SETEXEC);
  off(&a, 1);
  setenv(MARK, "1", 1);
  posix_spawn(NULL, self, NULL, &a, argv, environ);
  unsetenv(MARK); // 여기 오면 실패한 것이다. 신분 없이라도 띄운다
}

static start_fn node_start(const char *lib) {
  void *h = dlopen(lib, RTLD_NOW | RTLD_GLOBAL);
  start_fn f = h ? (start_fn)dlsym(h, "_ZN4node5StartEiPPc") : NULL;
  if (!f) fprintf(stderr, "otto-terminal: %s\n", dlerror());
  return f;
}

static volatile pid_t child;
static void pass(int s) { kill(child, s); }

/** 이 프로세스가 끝나면 자손이 신분을 잃는다 → 끄라는 신호는 넘겨만 주고, node 가 끝난 뒤에 끝난다 */
static int hold(char **argv) {
  sigset_t block, before;
  sigemptyset(&block);
  sigaddset(&block, SIGTERM), sigaddset(&block, SIGINT), sigaddset(&block, SIGHUP);
  sigprocmask(SIG_BLOCK, &block, &before);
  posix_spawnattr_t a;
  posix_spawnattr_init(&a);
  posix_spawnattr_setflags(&a, POSIX_SPAWN_SETSIGMASK);
  posix_spawnattr_setsigmask(&a, &before);
  pid_t p;
  int e = posix_spawn(&p, argv[0], NULL, &a, argv, environ);
  if (e) {
    fprintf(stderr, "otto-terminal: %s: %s\n", argv[0], strerror(e));
    return 127;
  }
  child = p;
  signal(SIGTERM, pass), signal(SIGINT, pass), signal(SIGHUP, pass);
  signal(SIGUSR1, SIG_IGN), signal(SIGUSR2, SIG_IGN);
  sigprocmask(SIG_SETMASK, &before, NULL);
  int st;
  while (waitpid(p, &st, 0) < 0)
    if (errno != EINTR) return 1;
  return WIFEXITED(st) ? WEXITSTATUS(st) : 128 + WTERMSIG(st);
}

static int access_state(void) {
  static const char *const names[][2] = {
      {"fullDisk", "kTCCServiceSystemPolicyAllFiles"},
      {"documents", "kTCCServiceSystemPolicyDocumentsFolder"},
      {"desktop", "kTCCServiceSystemPolicyDesktopFolder"},
      {"downloads", "kTCCServiceSystemPolicyDownloadsFolder"},
      {"removable", "kTCCServiceSystemPolicyRemovableVolumes"},
  };
  void *h = dlopen("/System/Library/PrivateFrameworks/TCC.framework/TCC", RTLD_NOW);
  preflight_fn f = h ? (preflight_fn)dlsym(h, "TCCAccessPreflight") : NULL;
  if (!f) return 1;
  for (size_t i = 0; i < sizeof names / sizeof *names; i++) {
    CFStringRef s = CFStringCreateWithCString(NULL, names[i][1], kCFStringEncodingUTF8);
    int r = f(s, NULL);
    printf("%s %s\n", names[i][0], r == 0 ? "granted" : r == 1 ? "denied" : "unknown");
    CFRelease(s);
  }
  return 0;
}

int main(int argc, char **argv) {
  const char *c = argc > 1 ? argv[1] : "";
  if (!strcmp(c, "node") && argc > 3) {
    own(argv);
    if (!strcmp(argv[2], "-")) return hold(argv + 3);
    start_fn f = node_start(argv[2]);
    return f ? f(argc - 3, argv + 3) : 127;
  }
  if (!strcmp(c, "check") && argc == 3) return node_start(argv[2]) ? 0 : 1;
  if (!strcmp(c, "who") && argc == 3) {
    pid_t p = atoi(argv[2]), r = responsible(p);
    struct proc_bsdinfo b;
    char f[PROC_PIDPATHINFO_MAXSIZE] = "";
    if (proc_pidinfo(p, PROC_PIDTBSDINFO, 0, &b, sizeof b) != sizeof b || r <= 0) return 1;
    proc_pidpath(r, f, sizeof f);
    printf("%d %d %s\n", b.pbi_ppid, r, f);
    return 0;
  }
  if (!strcmp(c, "access")) {
    own(argv);
    return access_state();
  }
  // 사람이 앱을 눌러 연 것: 할 일이 없다
  return 0;
}

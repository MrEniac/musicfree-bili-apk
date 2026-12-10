// ninja 包装器：给 AGP 调起的 ninja 强制加 -j，避开并行 clang 把内存打爆（LLVM ERROR: out of memory）
// 用法：把 SDK 里的 ninja.exe 改名为 ninja-real.exe，本程序编译成 ninja.exe 放在同一目录
// 并行度可用环境变量 NINJA_JOBS 覆盖，默认 4
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;

internal static class NinjaWrapper
{
    private static string Quote(string s)
    {
        if (s.Length > 0 && s.IndexOfAny(new[] { ' ', '\t', '\n', '\v', '"' }) == -1)
        {
            return s;
        }

        var sb = new StringBuilder();
        sb.Append('"');
        for (var i = 0; i < s.Length; i++)
        {
            var backslashes = 0;
            while (i < s.Length && s[i] == '\\')
            {
                backslashes++;
                i++;
            }

            if (i == s.Length)
            {
                sb.Append('\\', backslashes * 2);
                break;
            }

            if (s[i] == '"')
            {
                sb.Append('\\', (backslashes * 2) + 1);
                sb.Append('"');
            }
            else
            {
                sb.Append('\\', backslashes);
                sb.Append(s[i]);
            }
        }

        sb.Append('"');
        return sb.ToString();
    }

    private static int Main(string[] args)
    {
        var dir = AppDomain.CurrentDomain.BaseDirectory;
        var real = Path.Combine(dir, "ninja-real.exe");
        if (!File.Exists(real))
        {
            Console.Error.WriteLine("ninja-real.exe not found in " + dir);
            return 127;
        }

        var jobs = Environment.GetEnvironmentVariable("NINJA_JOBS");
        if (string.IsNullOrEmpty(jobs))
        {
            jobs = "4";
        }

        var list = new List<string>(args);
        var hasJobs = false;
        for (var i = 0; i < list.Count; i++)
        {
            if (list[i] == "-j" || list[i].StartsWith("-j"))
            {
                hasJobs = true;
                break;
            }
        }

        if (!hasJobs)
        {
            list.Insert(0, "-j");
            list.Insert(1, jobs);
        }

        var sb = new StringBuilder();
        for (var i = 0; i < list.Count; i++)
        {
            if (i > 0)
            {
                sb.Append(' ');
            }

            sb.Append(Quote(list[i]));
        }

        var psi = new ProcessStartInfo
        {
            FileName = real,
            Arguments = sb.ToString(),
            UseShellExecute = false,
            WorkingDirectory = Environment.CurrentDirectory,
        };

        var process = Process.Start(psi);
        if (process == null)
        {
            return 126;
        }

        process.WaitForExit();
        return process.ExitCode;
    }
}

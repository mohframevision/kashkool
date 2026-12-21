<div dir="rtl">

# كشكول

لوحات لترتيب الأفكار، وصفحات للكتابة، وجداول للمتابعة، في برنامج واحد لويندوز.
يعمل بلا إنترنت وبلا حساب، وملاحظاتك ملفات على جهازك.
هو أول تطبيقات [مشروع 100](https://torilu.com/100.html) من توريلو.

## التشغيل

نزّل `Kashkool.zip`، فك ضغطه، وافتح `Kashkool.exe`. لا يحتاج تثبيتاً.
يحتاج ويندوز 10 أو 11 بنظام 64 بت.
قد يظهر تحذير أزرق لأن البرنامج غير موقّع بشهادة مدفوعة: «مزيد من المعلومات» ثم «تشغيل على أي حال».

## كيف صُنع

- **النافذة والملفات:** برنامج ويندوز صغير بلغة سي شارب. يعرض الواجهة داخل محرّك متصفح إيدج الموجود في ويندوز، بدل أن يحمل معه متصفحاً كاملاً.
- **الواجهة:** كود بسيط بلا إطار عمل. محرّر الكتابة من مكتبة Tiptap، والأيقونات من Lucide، والخط IBM Plex Sans Arabic.
- **الحفظ:** كل صفحة ملف مستقل. يُكتب ملف جديد ثم يحل محل القديم دفعة واحدة، فلا يضيع القديم إن انقطعت الكهرباء.
- **السرعة:** لا يُرسم إلا ما تراه. جرّبناه على لوحة من ألف بطاقة، وجدول من خمسة آلاف صف، وألفي صفحة.
- **الكود** كتبه Claude، وهو أداة ذكاء اصطناعي، بقرارات صاحب توريلو وتجربته.
- **الفحص:** برنامج يفتح كشكول الحقيقي ويضغط أزراره ويقرأ ما حُفظ على القرص، وآخر يضغط عشوائياً آلاف المرات ثم يتأكد أن شيئاً لم يتلف.

المراجع التي أُخذت منها قواعد الاستعمال والحركة في ملف `المراجع.md`.

## الأخطاء والنواقص المعروفة

- جُرّب على ويندوز 11 فقط، ونتوقع أن يعمل على ويندوز 10.
- على ويندوز فقط. لا يوجد تطبيق هاتف، ولا مزامنة بين الأجهزة، ولا مشاركة مع الآخرين.
- لا يحدّث نفسه. لتعرف بنسخة جديدة زر الصفحة.
- الملفات والنسخة الاحتياطية غير مشفّرة.
- النسخة الاحتياطية لا تشمل «النسخ السابقة» للصفحات.
- الصورة أو الملف المحذوف من لوحة يبقى في مجلد كشكول ويأخذ مساحة.
- لا يمكن سحب صفحة من القائمة الجانبية إلى داخل نص صفحة أخرى. استعمل @ بدلاً من ذلك.
- لا يمكن الانتقال بين بطاقات اللوحة بلوحة المفاتيح وحدها.
- بعض صيغ الفيديو والصوت لا تعمل داخل اللوحة، فتُفتح ببرنامجها.
- بطاقة الخريطة وعنوان الرابط يحتاجان إنترنت عند الإضافة.

وجدت خطأ غيرها؟ افتح بلاغاً في صفحة المشروع على GitHub، أو راسل [حساب توريلو في إنستقرام](https://www.instagram.com/torilu.bh/).

## ما يخرج من جهازك

كشكول لا يرسل شيئاً، إلا في حالتين تبدؤهما أنت:
- إضافة خريطة ترسل اسم المكان إلى OpenStreetMap، وتسأل torilu.com عن عنوان خدمة الخرائط.
- إضافة رابط تفتح موقعه مرة واحدة لجلب عنوانه وصورته.

</div>

---

# Kashkool

Boards for arranging ideas, pages for writing and tables for tracking, in one Windows app.
It works offline, with no account, and your notes are files on your own computer.
It is the first app of [Project 100](https://torilu.com/en/100.html) by Torilu.

## Run it

Download `Kashkool.zip`, extract it and open `Kashkool.exe`. There is nothing to install. Windows 10 or 11, 64-bit.
Windows may show a blue warning because the app is not signed with a paid certificate: "More info", then "Run anyway".

## How it was made

- **Window and files:** a small C# program. It shows the interface in the Edge engine that is already part of Windows instead of carrying a browser with it.
- **Interface:** plain JavaScript without a framework. The text editor is Tiptap, the icons are Lucide, the typeface is IBM Plex Sans Arabic.
- **Saving:** every page is its own file. A new file is written, then swapped in for the old one, so a power cut does not lose the old one.
- **Speed:** only what you see is drawn. We tried it with a board of 1,000 cards, a table of 5,000 rows and 2,000 pages.
- **The code** was written by Claude, an AI tool, following the decisions and the testing of Torilu's owner.
- **Testing:** a program opens the real Kashkool, presses its buttons and reads what was saved to disk. Another presses at random thousands of times, then checks that nothing was damaged.

## Known mistakes and gaps

- Tested on Windows 11 only; Windows 10 should work.
- Windows only. No phone app, no sync between devices, no sharing.
- It does not update itself. Visit the page to hear of a new version.
- Files and backups are not encrypted.
- Backups do not include the "Earlier versions" of pages.
- A picture or file deleted from a board stays in the Kashkool folder and takes up space.
- A page cannot be dragged from the sidebar into another page's text. Use @ instead.
- You cannot move between the cards of a board with the keyboard alone.
- Some video and audio formats do not play on a board; they open in their own app.
- A map card and a link's title need the internet when you add them.

Found another? Open an issue on GitHub, or write to [Torilu on Instagram](https://www.instagram.com/torilu.bh/).

## What leaves your computer

Kashkool sends nothing, except in two cases that you start:
- Adding a map sends the place's name to OpenStreetMap, and asks torilu.com for the address of the map service.
- Adding a link visits that site once, to get its title and picture.

## Build it

Needs the .NET 8 SDK, Node 22 and Python 3.

```sh
cd ui && npm ci && sh build.sh     # builds ../app
node test/ui.mjs                   # tests the real app, off-screen
sh ../release.sh                   # the two files to publish, in ../release
```

MIT licence. The licences of the parts it uses come with the download, in `Licenses.txt`.
